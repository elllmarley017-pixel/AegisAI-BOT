'use strict';

/**
 * Handler mention: satu-satunya pintu masuk percakapan AI.
 * Alur: validasi -> rate limit -> placeholder "Thinking..." -> susun konteks ->
 * panggil AI -> pecah pesan -> edit placeholder -> kirim sisa chunk.
 */

const { PermissionFlagsBits } = require('discord.js');
const { splitMessage } = require('../utils/messageSplitter');
const { sanitizeOutgoing } = require('../utils/sanitize');
const { AIServiceError } = require('../services/aiService');
const { SAFE_MENTIONS, hasMention, stripMention } = require('../utils/mention');

const THINKING_TEXT = 'Thinking...';
const RESET_COMMANDS = new Set(['reset', '!reset', '/reset', 'reset context', 'reset']);

// Batas panjang pesan Discord sendiri (bukan setting bot) — input di atas ini
// sudah ditolak Discord sebelum sampai ke handler.
const DISCORD_INPUT_LIMIT = 2000;

function createMentionHandler({ client, aiService, contextStore, rateLimiter, logger }) {
  /** Apakah bot boleh mengirim pesan di channel ini? */
  function canSend(channel) {
    if (!channel) return false;
    if (typeof channel.isSendable === 'function' && !channel.isSendable()) return false;
    if (typeof channel.isTextBased === 'function' && !channel.isTextBased()) return false;

    const perms = typeof channel.permissionsFor === 'function' ? channel.permissionsFor(client.user) : null;
    if (!perms) return true; // DM / channel tanpa permission cache
    return perms.has(PermissionFlagsBits.ViewChannel)
      && perms.has(PermissionFlagsBits.SendMessages)
      && perms.has(PermissionFlagsBits.ReadMessageHistory);
  }

  async function safeEdit(message, content) {
    try {
      return await message.edit({ content, allowedMentions: SAFE_MENTIONS });
    } catch (err) {
      logger.warn(`[mentionHandler] placeholder edit failed: ${describeDiscordError(err)}`);
      return null;
    }
  }

  /** Pesan error ramah-pengguna, tanpa detail sensitif. */
  async function reportError(err, message) {
    let text;

    if (err instanceof AIServiceError) {
      text = `⚠️ ${err.message}`;
      logger.error(`[mentionHandler] AI failed: ${err.code}${err.status ? ` (HTTP ${err.status})` : ''} — ${err.detail || err.message}`);
    } else if (err?.code === 50013) {
      text = '⚠️ Bot cannot send messages in this channel.';
      logger.error('[mentionHandler] Missing Permissions (50013)');
    } else if (err?.code === 10008) {
      logger.warn('[mentionHandler] original message was deleted');
      return;
    } else {
      text = '⚠️ Internal error. Try again shortly.';
      logger.error(`[mentionHandler] unexpected error: ${err?.stack || err}`);
    }

    try {
      if (message.channel?.isSendable?.() !== false) {
        await message.channel.send({ content: text, allowedMentions: SAFE_MENTIONS });
      }
    } catch (sendErr) {
      logger.warn(`[mentionHandler] failed to send error notice: ${describeDiscordError(sendErr)}`);
    }
  }

  return async function handleMessage(message) {
    try {
      // 1. Abaikan bot (termasuk diri sendiri) — mencegah infinite loop
      if (!message.author || message.author.bot) return;
      if (message.system) return;

      const id = client.user?.id;
      if (!id) return;

      // 2. Hanya mention langsung. Regex pada content, bukan message.mentions,
      //    supaya reply-ping ke bot tidak ikut memicu.
      if (!hasMention(message.content, id)) return;

      // 3. Validasi channel & izin
      if (!canSend(message.channel)) {
        logger.warn(`[mentionHandler] no send permission in ${message.channelId}`);
        return;
      }

      // 4. Isi pesan setelah mention
      const prompt = stripMention(message.content, id);
      if (!prompt) return; // mention kosong -> diabaikan

      // 5. Mekanisme reset context
      if (RESET_COMMANDS.has(prompt.toLowerCase())) {
        const removed = contextStore.reset(message.author.id, message.channelId);
        await message.reply({
          content: removed ? 'Conversation context reset.' : 'No context to reset.',
          allowedMentions: SAFE_MENTIONS,
        });
        return;
      }

      // 6. Validasi panjang input
      if (prompt.length > DISCORD_INPUT_LIMIT) {
        await message.reply({
          content: `Message too long (${prompt.length} chars). Max ${DISCORD_INPUT_LIMIT}.`,
          allowedMentions: SAFE_MENTIONS,
        });
        return;
      }

      // 7. Rate limit per pengguna
      const limit = rateLimiter.check(message.author.id);
      if (!limit.allowed) {
        const secs = Math.ceil(limit.retryAfterMs / 1000);
        await message.reply({
          content: `Slow down. Try again in ${secs}s.`,
          allowedMentions: SAFE_MENTIONS,
        });
        return;
      }
      rateLimiter.consume(message.author.id);

      // 8. Placeholder "Thinking..."
      let placeholder = null;
      try {
        await message.channel.sendTyping?.().catch?.(() => {});
        placeholder = await message.reply({ content: THINKING_TEXT, allowedMentions: SAFE_MENTIONS });
      } catch (err) {
        logger.warn(`[mentionHandler] failed to send placeholder: ${describeDiscordError(err)}`);
        return;
      }

      // 9. Susun konteks (riwayat + pesan baru)
      const history = contextStore.getHistory(message.author.id, message.channelId);
      const messages = [...history, { role: 'user', content: prompt }];

      // 10. Panggil AI
      const result = await aiService.chat(messages);

      // 11. Simpan konteks (hanya bila sukses)
      contextStore.append(message.author.id, message.channelId, [
        { role: 'user', content: prompt },
        { role: 'assistant', content: result.content },
      ]);

      // 12. Sanitasi + pecah ke batas Discord
      const chunks = splitMessage(sanitizeOutgoing(result.content));
      if (chunks.length === 0) {
        await safeEdit(placeholder, 'AI returned an empty response.');
        return;
      }

      await safeEdit(placeholder, chunks[0]);

      for (let i = 1; i < chunks.length; i++) {
        try {
          await message.channel.send({ content: chunks[i], allowedMentions: SAFE_MENTIONS });
        } catch (err) {
          logger.warn(`[mentionHandler] failed to send chunk #${i + 1}: ${describeDiscordError(err)}`);
          break;
        }
      }

      logger.info(`[mentionHandler] replied (${chunks.length} messages, ${result.content.length} chars) to ${message.author.tag}`);
    } catch (err) {
      await reportError(err, message);
    }
  };
}

function describeDiscordError(err) {
  if (!err) return 'unknown';
  return `${err.code || err.name || 'Error'}: ${err.message || ''}`.trim();
}

module.exports = createMentionHandler;
module.exports.THINKING_TEXT = THINKING_TEXT;
module.exports.RESET_COMMANDS = RESET_COMMANDS;
module.exports.DISCORD_INPUT_LIMIT = DISCORD_INPUT_LIMIT;
