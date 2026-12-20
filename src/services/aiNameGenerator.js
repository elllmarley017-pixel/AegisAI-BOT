'use strict';

/**
 * Penghasil nama role & channel lewat AI.
 * Tidak ada daftar nama statis — seluruh nama berasal dari respons model,
 * lalu dibersihkan & divalidasi di sini sebelum menyentuh Discord.
 */

const { askJson } = require('../utils/aiJson');

const ROLE_NAME_LIMIT = 100;
const CHANNEL_NAME_LIMIT = 100;

const THEMES = {
  elegant: 'elegant, clean, premium, formal, classy',
  gamer: 'gaming, competitive, energetic, esports, arcade',
  coding: 'developer, technology, software engineering, technical',
};

const SYSTEM_PROMPT = [
  'You design Discord server identities.',
  'Reply with valid JSON only: no prose, no markdown, no code fence.',
  'Every name must be unique and contain no newline.',
].join(' ');

/* ───────────────────────── sanitasi ───────────────────────── */

const CONTROL = /[\u0000-\u001F\u007F]/g;

function cleanText(value) {
  if (typeof value !== 'string') return '';
  return value.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
}

/** Nama role: maks 100 char, tanpa newline, tidak boleh "everyone"/"here". */
function sanitizeRoleName(raw) {
  let name = cleanText(raw).replace(/^@+/, '').trim();
  if (!name) return null;
  if (/^(everyone|here)$/i.test(name)) return null;
  if (name.length > ROLE_NAME_LIMIT) name = name.slice(0, ROLE_NAME_LIMIT).trim();
  return name || null;
}

/* ───────────────────────── emoji ───────────────────────── */

// Pemisah resmi format channel: <emoji>┃<nama>
const CHANNEL_EMOJI_SEPARATOR = '┃';

// Cadangan hanya bila AI tidak menyertakan emoji padahal emoji:on
const FALLBACK_EMOJI_BY_TYPE = {
  text: '💬',
  voice: '🔊',
  category: '📁',
  forum: '🗂️',
  announcement: '📢',
};

const graphemeSegmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

function isEmojiGrapheme(segment) {
  return /\p{Extended_Pictographic}/u.test(segment);
}

/** Ambil satu emoji pertama dari sebuah teks ('' bila tidak ada). */
function extractEmoji(raw) {
  const text = cleanText(raw);
  if (!text) return '';
  for (const { segment } of graphemeSegmenter.segment(text)) {
    if (isEmojiGrapheme(segment)) return segment;
  }
  return '';
}

/** Buang seluruh emoji (termasuk ZWJ sequence) dari teks. */
function stripEmoji(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  let out = '';
  for (const { segment } of graphemeSegmenter.segment(raw)) {
    if (!isEmojiGrapheme(segment)) out += segment;
  }
  return out;
}

/**
 * Format resmi: `<emoji>┃<nama>` saat emoji aktif, `<nama>` saat nonaktif.
 * Panjang total dijaga ≤ 100 karakter (batas Discord).
 */
function composeChannelName(base, emoji = '') {
  const name = String(base || '').trim();
  if (!name) return '';
  if (!emoji) return name.slice(0, CHANNEL_NAME_LIMIT);

  const budget = CHANNEL_NAME_LIMIT - emoji.length - CHANNEL_EMOJI_SEPARATOR.length;
  const trimmed = name.length > budget
    ? name.slice(0, budget).replace(/[-_~\s]+$/, '')
    : name;
  return `${emoji}${CHANNEL_EMOJI_SEPARATOR}${trimmed}`;
}

/**
 * Nama channel.
 * text-like → lowercase, spasi jadi '-', hanya huruf/angka/-/_/~
 * voice & category → boleh spasi dan huruf besar
 * allowEmoji=false → seluruh emoji dibuang (dipakai saat emoji:off)
 */
function sanitizeChannelName(raw, type = 'text', { allowEmoji = true } = {}) {
  const cleaned = cleanText(allowEmoji ? raw : stripEmoji(raw));
  const base = cleaned;
  if (!base) return null;

  if (type === 'voice' || type === 'category') {
    const name = base.length > CHANNEL_NAME_LIMIT ? base.slice(0, CHANNEL_NAME_LIMIT).trim() : base;
    return name || null;
  }

  let name = base
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}\p{Extended_Pictographic}\u200d\ufe0f\-_~]/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_~]+|[-_~]+$/g, '');

  if (name.length > CHANNEL_NAME_LIMIT) name = name.slice(0, CHANNEL_NAME_LIMIT).replace(/[-_~]+$/, '');
  return name || null;
}

/** Kunci pembanding untuk deteksi duplikat (tanpa emoji, tanpa pemisah). */
function normalizeKey(raw) {
  return String(raw || '')
    .replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Pastikan nama unik: bila bentrok, beri akhiran angka. */
function uniqueName(name, takenSet, isChannel = false) {
  if (!takenSet.has(name.toLowerCase())) {
    takenSet.add(name.toLowerCase());
    return name;
  }
  for (let i = 2; i < 100; i++) {
    const candidate = isChannel ? `${name}-${i}` : `${name} ${i}`;
    const trimmed = candidate.length > CHANNEL_NAME_LIMIT ? candidate.slice(0, CHANNEL_NAME_LIMIT - 3) + `-${i}` : candidate;
    if (!takenSet.has(trimmed.toLowerCase())) {
      takenSet.add(trimmed.toLowerCase());
      return trimmed;
    }
  }
  return name;
}

/* ───────────────────────── generator ───────────────────────── */

/**
 * @returns {Promise<Map<string, string>>} roleId -> nama baru
 */
async function generateRoleNames(aiService, { roles, theme, emoji }) {
  const themeDesc = THEMES[theme] || THEMES.elegant;
  const emojiRule = emoji
    ? 'Start every name with one emoji that fits the theme.'
    : 'No emoji at all, not even pictographs.';

  const list = roles.map((r) => `- id: ${r.id} | current name: ${r.name}`).join('\n');

  const user = [
    `Server theme: ${theme} (${themeDesc}).`,
    emojiRule,
    'Rename these roles to be more appealing and consistent with the theme. Do not create roles. Do not change ids.',
    'Reply with JSON only: {"roles":[{"id":"<id>","name":"<new name>"}]}',
    'Rules: one entry per id below, max 100 chars, unique, no newline, never use "everyone" or "here".',
    '',
    'Roles:',
    list,
  ].join('\n');

  const data = await askJson(aiService, { system: SYSTEM_PROMPT, user });
  const map = new Map();
  const list_out = Array.isArray(data.roles) ? data.roles : [];

  for (const item of list_out) {
    if (!item || typeof item.id !== 'string') continue;
    const name = sanitizeRoleName(item.name);
    if (!name) continue;
    map.set(item.id, name);
  }
  return map;
}

/**
 * Rekomendasi channel baru.
 * `name` yang dikembalikan sudah diformat: `<emoji>┃<nama>` bila emoji aktif.
 * @returns {Promise<Array<{name: string, base: string, emoji: string, type: string, category: string|null, topic: string|null, purpose: string|null}>>}
 */
async function generateNewChannels(aiService, { existing, theme, emoji, stats = {} }) {
  const themeDesc = THEMES[theme] || THEMES.elegant;
  const emojiRule = emoji
    ? 'For each channel, set "emoji" to ONE emoji that fits its category and function (e.g. 📢 announcement, 🎮 gaming, 🔊 voice).'
    : 'Set "emoji" to null and put no emoji in "name".';
  const nameRule = emoji
    ? 'The "name" field is a plain name: lowercase letters, digits, hyphens. Do NOT put emoji or separators inside "name".'
    : 'The "name" field is a plain name: lowercase letters, digits, hyphens. No emoji.';

  const existingList = existing.length
    ? existing.map((c) => `- [${c.type}] ${c.name}${c.category ? ` (category: ${c.category})` : ''}`).join('\n')
    : '- (server is empty)';

  const user = [
    `Server theme: ${theme} (${themeDesc}).`,
    emojiRule,
    nameRule,
    `Members: ${stats.members ?? 'unknown'} | roles: ${stats.roles ?? 'unknown'} | channels: ${existing.length}.`,
    'Analyze the server below, then pick channels that do NOT exist yet and are worth adding.',
    'Never recommend a channel that already exists, by name or by function.',
    'Reply with JSON only: {"channels":[{"name":"<plain name>","emoji":"<one emoji or null>","type":"text|voice|category|forum|announcement","category":"<category name or null>","topic":"<short description or null>"}]}',
    'Rules: max 8 channels, unique names, max 90 chars, no newline.',
    '',
    'Existing channels:',
    existingList,
  ].join('\n');

  const data = await askJson(aiService, { system: SYSTEM_PROMPT, user });
  const raw = Array.isArray(data.channels) ? data.channels : [];

  return raw
    .map((item) => {
      if (!item || typeof item.name !== 'string') return null;
      const type = ['text', 'voice', 'category', 'forum', 'announcement'].includes(item.type) ? item.type : 'text';

      // Emoji selalu berasal dari AI; nama dasar selalu bersih dari emoji
      const pickedEmoji = emoji
        ? (extractEmoji(item.emoji) || extractEmoji(item.name) || FALLBACK_EMOJI_BY_TYPE[type] || '💬')
        : '';

      const base = sanitizeChannelName(item.name, type, { allowEmoji: false });
      if (!base) return null;

      const name = composeChannelName(base, pickedEmoji);
      const category = item.category ? cleanText(item.category) : null;
      const topic = item.topic ? cleanText(item.topic).slice(0, 1024) : null;
      return { name, base, emoji: pickedEmoji, type, category, topic, purpose: cleanText(item.name) };
    })
    .filter(Boolean);
}

/**
 * Nama baru untuk channel yang sudah ada.
 * Nilai Map sudah diformat: `<emoji>┃<nama>` bila emoji aktif.
 * @returns {Promise<Map<string, string>>}
 */
async function generateChannelRenames(aiService, { channels, theme, emoji }) {
  const themeDesc = THEMES[theme] || THEMES.elegant;
  const emojiRule = emoji
    ? 'For each channel, set "emoji" to ONE emoji that fits its category and function.'
    : 'Set "emoji" to null and put no emoji in "name".';
  const nameRule = emoji
    ? 'The "name" field is a plain name: lowercase letters, digits, hyphens. Do NOT put emoji or separators inside "name".'
    : 'The "name" field is a plain name: lowercase letters, digits, hyphens. No emoji.';

  const list = channels.map((c) => `- id: ${c.id} | [${c.type}] current name: ${c.name}`).join('\n');

  const user = [
    `Server theme: ${theme} (${themeDesc}).`,
    emojiRule,
    nameRule,
    'Rename these channels to be more appealing, professional, and on-theme.',
    'Do not change structure, categories, or ids. Do not create channels.',
    'Reply with JSON only: {"channels":[{"id":"<id>","name":"<plain name>","emoji":"<one emoji or null>"}]}',
    'Rules: one entry per id, max 90 chars, unique, no newline.',
    '',
    'Channels:',
    list,
  ].join('\n');

  const data = await askJson(aiService, { system: SYSTEM_PROMPT, user });
  const map = new Map();

  for (const item of Array.isArray(data.channels) ? data.channels : []) {
    if (!item || typeof item.id !== 'string' || typeof item.name !== 'string') continue;
    const target = channels.find((c) => c.id === item.id);
    const type = target?.type ?? 'text';

    const pickedEmoji = emoji
      ? (extractEmoji(item.emoji) || extractEmoji(item.name) || FALLBACK_EMOJI_BY_TYPE[type] || '💬')
      : '';

    const base = sanitizeChannelName(item.name, type, { allowEmoji: false });
    if (!base) continue;

    map.set(item.id, composeChannelName(base, pickedEmoji));
  }
  return map;
}

module.exports = {
  THEMES,
  ROLE_NAME_LIMIT,
  CHANNEL_NAME_LIMIT,
  CHANNEL_EMOJI_SEPARATOR,
  FALLBACK_EMOJI_BY_TYPE,
  sanitizeRoleName,
  sanitizeChannelName,
  extractEmoji,
  stripEmoji,
  composeChannelName,
  normalizeKey,
  uniqueName,
  cleanText,
  generateRoleNames,
  generateNewChannels,
  generateChannelRenames,
};
