'use strict';

/**
 * Sanitasi teks keluar (output AI) sebelum dikirim ke Discord.
 * Discord sendiri tetap dipasangi allowedMentions: { parse: [] } — ini lapis kedua.
 */

// Karakter kontrol yang tidak boleh masuk message content (kecuali \n dan \t)
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function sanitizeOutgoing(text) {
  if (typeof text !== 'string') return '';

  return text
    .replace(CONTROL_CHARS, '')
    // @everyone / @here → sisipkan zero-width space supaya tidak memicu ping
    .replace(/@(everyone|here)/gi, '@\u200b$1')
    // <@id>, <@!id>, <@&id> → netralkan mention user/role
    .replace(/<@(!?)(\d+)>/g, '<@$1\u200b$2>')
    .replace(/<@&(\d+)>/g, '<@&\u200b$1>')
    // slash command mention
    .replace(/<\/(\S+):(\d+)>/g, '/$1')
    .trim();
}

module.exports = { sanitizeOutgoing };
