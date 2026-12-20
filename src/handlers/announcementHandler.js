'use strict';

/**
 * Role-Based Announcement.
 * Perintah: `@bot #channel <text>` — hanya untuk pemegang role ANNOUNCEMENT_ROLE_ID.
 * Handler mengembalikan `true` bila pesan dianggap perintah announcement
 * (termasuk saat ditolak), sehingga tidak diteruskan ke handler AI.
 */

const { PermissionFlagsBits } = require('discord.js');
const { SAFE_MENTIONS, hasMention, stripMention } = require('../utils/mention');

const ANNOUNCEMENT_ROLE_ID = '1444492204323246231';
const DISCORD_MESSAGE_LIMIT = 2000;

// allowedMentions eksplisit: @everyone benar-benar terkirim, mention lain diblokir
const ANNOUNCEMENT_MENTIONS = {
  parse: ['everyone'],
  roles: [ANNOUNCEMENT_ROLE_ID],
  users: [],
  repliedUser: false,
};

function buildAnnouncement(text) {
  return `# ANNOUNCEMENT 📢\n\nFrom: <@&${ANNOUNCEMENT_ROLE_ID}>\n\n"${text}"\n\n@everyone`;
}

// Sisa kuota karakter untuk teks pengguna setelah template terpasang
const ANNOUNCEMENT_TEXT_LIMIT = DISCORD_MESSAGE_LIMIT - buildAnnouncement('').length;

function describeDiscordError(err) {
  if (!err) return 'unknown';
  return `${err.code || err.name || 'Error'}: ${err.message || ''}`.trim();
}

function createAnnouncementHandler({ client, logger }) {
  async function reply(message, content) {
    try {
      return await message.reply({ content, allowedMentions: SAFE_MENTIONS });
    } catch (err) {
      logger.warn(`[announcement] reply failed: ${describeDiscordError(err)}`);
      return null;
    }
  }

  return async function handleAnnouncement(message) {
    try {
      // 0. Abaikan bot & pesan sistem
      if (!message.author || message.author.bot) return false;
      if (message.system) return false;

      const botId = client.user?.id;
      if (!botId) return false;

      // 1. Harus mention bot
      if (!hasMention(message.content, botId)) return false;

      // 2. Bentuk perintah: `#channel <text>` setelah mention
      const rest = stripMention(message.content, botId);
      const match = /^<#(\d+)>\s*([\s\S]*)$/.exec(rest);
      if (!match) return false; // bukan perintah announcement -> lanjut ke AI

      const targetChannelId = match[1];
      const text = match[2].trim();

      // 3. Verifikasi role — wajib, tidak ada jalur bypass
      const memberHasRole = Boolean(
        message.guild && message.member?.roles?.cache?.has(ANNOUNCEMENT_ROLE_ID)
      );
      if (!memberHasRole) {
        await reply(
          message,
          `❌ Access denied. Announcement requires role <@&${ANNOUNCEMENT_ROLE_ID}>.`
        );
        logger.info(`[announcement] denied for ${message.author.tag} (missing role)`);
        return true;
      }

      // 4. Validasi isi pesan
      if (!text) {
        await reply(message, '❌ Empty announcement. Format: `@bot #channel <text>`.');
        return true;
      }
      if (text.length > ANNOUNCEMENT_TEXT_LIMIT) {
        await reply(
          message,
          `❌ Text too long (${text.length} chars). Max ${ANNOUNCEMENT_TEXT_LIMIT}.`
        );
        return true;
      }

      // 5. Validasi channel tujuan
      let target = message.guild?.channels?.cache?.get(targetChannelId) || null;
      if (!target) {
        target = await client.channels.fetch(targetChannelId).catch(() => null);
      }
      if (!target) {
        await reply(message, `❌ Channel <#${targetChannelId}> not found or not accessible.`);
        return true;
      }
      if (target.guildId !== message.guildId) {
        await reply(message, '❌ Target channel must be on this server.');
        return true;
      }
      if (typeof target.isTextBased === 'function' && !target.isTextBased()) {
        await reply(message, `❌ <#${targetChannelId}> is not a text channel.`);
        return true;
      }

      // 6. Cek permission bot di channel tujuan
      const perms = typeof target.permissionsFor === 'function' ? target.permissionsFor(client.user) : null;
      if (perms) {
        const missing = [];
        if (!perms.has(PermissionFlagsBits.ViewChannel)) missing.push('View Channel');
        if (!perms.has(PermissionFlagsBits.SendMessages)) missing.push('Send Messages');
        if (!perms.has(PermissionFlagsBits.MentionEveryone)) missing.push('Mention Everyone');
        if (missing.length > 0) {
          await reply(
            message,
            `❌ Bot missing permission in <#${targetChannelId}>: ${missing.join(', ')}.`
          );
          logger.warn(`[announcement] missing permission in ${targetChannelId}: ${missing.join(', ')}`);
          return true;
        }
      }

      // 7. Kirim announcement
      const payload = buildAnnouncement(text);
      try {
        await target.send({ content: payload, allowedMentions: ANNOUNCEMENT_MENTIONS });
      } catch (err) {
        if (err?.code === 50013) {
          await reply(message, `❌ Bot cannot send to <#${targetChannelId}>.`);
        } else if (err?.code === 10003) {
          await reply(message, `❌ Channel <#${targetChannelId}> is not accessible.`);
        } else if (err?.code === 50035) {
          await reply(message, '❌ Discord rejected the announcement content.');
        } else {
          await reply(message, '❌ Failed to send the announcement. Try again shortly.');
        }
        logger.error(`[announcement] send failed: ${describeDiscordError(err)}`);
        return true;
      }

      logger.info(`[announcement] sent to ${targetChannelId} by ${message.author.tag}`);
      await reply(message, `✅ Announcement sent to <#${targetChannelId}>.`);
      return true;
    } catch (err) {
      logger.error(`[announcement] unexpected error: ${err?.stack || err}`);
      await reply(message, '❌ Internal error while processing the announcement.');
      return true;
    }
  };
}

module.exports = createAnnouncementHandler;
module.exports.ANNOUNCEMENT_ROLE_ID = ANNOUNCEMENT_ROLE_ID;
module.exports.ANNOUNCEMENT_MENTIONS = ANNOUNCEMENT_MENTIONS;
module.exports.ANNOUNCEMENT_TEXT_LIMIT = ANNOUNCEMENT_TEXT_LIMIT;
module.exports.buildAnnouncement = buildAnnouncement;
