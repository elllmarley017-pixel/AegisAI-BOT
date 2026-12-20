'use strict';

/**
 * Helper mention yang dipakai bersama mentionHandler & announcementHandler.
 */

// allowedMentions ketat: tidak akan memicu ping apa pun (default semua handler)
const SAFE_MENTIONS = { parse: [], users: [], roles: [], repliedUser: false };

/** Apakah konten memuat mention langsung ke bot id tersebut? */
function hasMention(content, id) {
  if (typeof content !== 'string' || !id) return false;
  return new RegExp(`<@!?${id}>`).test(content);
}

/** Buang mention bot lalu rapikan spasi tanpa merusak newline. */
function stripMention(content, id) {
  const mentionRe = new RegExp(`<@!?${id}>`, 'g');
  return content
    .replace(mentionRe, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

module.exports = { SAFE_MENTIONS, hasMention, stripMention };
