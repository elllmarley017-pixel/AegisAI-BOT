'use strict';

/**
 * Anti-Link: hapus pesan berisi link di channel yang diaktifkan, lalu
 * terapkan aksi moderasi guild (none / kick / ban).
 * Pengecualian: Administrator, ManageGuild, ManageMessages, atau role
 * yang didaftarkan lewat /antilink exempt_role.
 */

const { PermissionFlagsBits } = require('discord.js');
const { infoEmbed, addField } = require('../utils/embeds');
const { SAFE_MENTIONS } = require('../utils/mention');

const URL_SCHEME = /\b(?:https?|ftp):\/\/[^\s<>"']+/i;
const WWW_PREFIX = /\bwww\.[a-z0-9-]+\.[a-z]{2,}[^\s<>"']*/i;
const DISCORD_INVITE = /\bdiscord(?:\.gg|(?:app)?\.com\/invite)\/[a-z0-9-]+/i;
const BARE_DOMAIN = new RegExp(
  '\\b[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.' +
  '(?:com|net|org|id|io|gg|me|xyz|ru|co|app|dev|site|online|info|biz|tv|link|ly|to|be|tk|ml|ga|cf|' +
  'club|store|shop|pro|live|top|icu|vip|cc|ws|pw|su|in|us|uk|de|fr|jp|kr|cn|br|nl|pl|tr|ir|eu|ca|' +
  'au|sg|my|ph|vn|th)\\b(?:\\/[^\\s<>"\']*)?',
  'i'
);

/** Apakah konten memuat URL / link? */
function containsLink(content) {
  if (typeof content !== 'string' || !content) return false;
  return URL_SCHEME.test(content)
    || WWW_PREFIX.test(content)
    || DISCORD_INVITE.test(content)
    || BARE_DOMAIN.test(content);
}

/** Anggota yang dikecualikan dari Anti-Link. */
function isExempt(member, store, guildId) {
  if (!member) return false;

  const perms = member.permissions;
  if (perms && typeof perms.has === 'function') {
    if (perms.has(PermissionFlagsBits.Administrator)) return true;
    if (perms.has(PermissionFlagsBits.ManageGuild)) return true;
    if (perms.has(PermissionFlagsBits.ManageMessages)) return true;
  }

  let roleIds = [];
  if (member.roles?.cache?.keys) roleIds = [...member.roles.cache.keys()];
  else if (Array.isArray(member._roles)) roleIds = member._roles;
  else if (Array.isArray(member.roles)) roleIds = member.roles;

  return store.hasExemptRole(guildId, roleIds);
}

function createAntiLinkHandler({ store, logger }) {
  async function sendNotice(message, embed) {
    try {
      const notice = await message.channel.send({ embeds: [embed], allowedMentions: SAFE_MENTIONS });
      const timer = setTimeout(() => { notice?.delete?.().catch?.(() => {}); }, 6000);
      timer.unref?.();
    } catch (err) {
      logger.warn(`[antilink] failed to send notice: ${err?.code || err?.message || err}`);
    }
  }

  return async function handleAntiLink(message) {
    try {
      if (!message.guildId || !message.channelId) return false;
      if (!message.author || message.author.bot || message.system) return false;
      if (!store.isEnabled(message.guildId, message.channelId)) return false;
      if (!containsLink(message.content)) return false;
      if (isExempt(message.member, store, message.guildId)) return false;

      // 1. Hapus pesan
      let deleted = true;
      try {
        await message.delete();
      } catch (err) {
        deleted = false;
        logger.warn(`[antilink] failed to delete message in ${message.channelId}: ${err?.code || err?.message || err}`);
      }

      // 2. Aksi moderasi sesuai konfigurasi guild
      const action = store.getAction(message.guildId);
      let actionResult = 'none';
      let actionDetail = 'Message deleted.';

      if (action === 'kick' || action === 'ban') {
        let member = message.member;
        if (!member && message.guild?.members?.fetch) {
          member = await message.guild.members.fetch(message.author.id).catch(() => null);
        }

        if (!member) {
          actionResult = 'failed';
          actionDetail = `Failed to \`${action}\`: member not found.`;
        } else {
          const reason = `Anti-Link: posted a link in ${message.channelId}`;
          try {
            if (action === 'kick') {
              if (member.kickable === false) throw Object.assign(new Error('not kickable'), { code: 'NOT_KICKABLE' });
              await member.kick(reason);
              actionResult = 'kick';
              actionDetail = `\`${message.author.tag}\` kicked.`;
            } else {
              if (member.bannable === false) throw Object.assign(new Error('not bannable'), { code: 'NOT_BANNABLE' });
              await member.ban({ reason, deleteMessageSeconds: 0 });
              actionResult = 'ban';
              actionDetail = `\`${message.author.tag}\` banned.`;
            }
          } catch (err) {
            actionResult = 'failed';
            actionDetail = `Failed \`${action}\`: ${err?.code === 'NOT_KICKABLE' || err?.code === 'NOT_BANNABLE'
              ? 'bot role is below the target.'
              : (err?.code === 50013 ? 'bot lacks Kick/Ban Members.' : (err?.message || 'Discord API error'))}`;
            logger.warn(`[antilink] ${action} action failed: ${err?.code || err?.message || err}`);
          }
        }
      }

      // 3. Notice singkat (auto-delete)
      const embed = infoEmbed('🛡️ Anti-Link', deleted ? 'Link message deleted.' : 'Link detected but delete failed (bot lacks permission).');
      addField(embed, 'Offender', `<@${message.author.id}>`, true);
      addField(embed, 'Action', actionDetail, true);
      await sendNotice(message, embed);

      logger.info(`[antilink] violation by ${message.author.tag} in ${message.channelId} — delete=${deleted} action=${actionResult}`);
      return true;
    } catch (err) {
      logger.error(`[antilink] unexpected error: ${err?.stack || err}`);
      return false;
    }
  };
}

module.exports = createAntiLinkHandler;
module.exports.containsLink = containsLink;
module.exports.isExempt = isExempt;
