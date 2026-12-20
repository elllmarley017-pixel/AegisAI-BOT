'use strict';

/**
 * Pemecah pesan untuk batas 2000 karakter Discord.
 * - Memotong pada batas paragraf -> baris -> spasi, bukan di tengah kata.
 * - Blok kode (fence) yang terpotong ditutup lalu dibuka ulang di chunk
 *   berikutnya, sehingga Markdown tetap valid di setiap pesan.
 */

const DISCORD_MAX_LENGTH = 2000;
const SAFE_LENGTH = 1900; // margin untuk zero-width space hasil sanitasi
const FENCE = '```';

/** Cari indeks potong terbaik di dalam `text` dengan budget `budget` karakter. */
function findBreakPoint(text, budget) {
  if (text.length <= budget) return text.length;

  const window = text.slice(0, budget);
  const minUseful = Math.floor(budget * 0.5);
  const candidates = ['\n\n', '\n', ' ', ',', '.'];

  for (const sep of candidates) {
    const idx = window.lastIndexOf(sep);
    if (idx >= minUseful) return idx + (sep === '\n\n' || sep === '\n' ? 1 : 0);
  }
  return budget; // tidak ada titik bagus -> potong paksa
}

/** Jumlah penanda fence pada sebuah potongan teks. */
function countFences(chunk) {
  const matches = chunk.match(/```/g);
  return matches ? matches.length : 0;
}

/** Bahasa fence terakhir yang dibuka di dalam chunk ('' bila tanpa bahasa). */
function lastFenceLang(chunk) {
  const re = /```([A-Za-z0-9_+\-.#]*)[ \t]*\n/g;
  let lang = '';
  let m;
  while ((m = re.exec(chunk)) !== null) lang = m[1] || '';
  return lang;
}

/**
 * @param {string} raw  teks mentah dari AI
 * @param {number} [limit]  panjang maksimum per pesan (<= 2000)
 * @returns {string[]} chunk siap kirim, tidak pernah berisi string kosong
 */
function splitMessage(raw, limit = SAFE_LENGTH) {
  if (typeof raw !== 'string') return [];

  const text = raw.replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  const max = Math.min(Math.max(200, limit), DISCORD_MAX_LENGTH);
  if (text.length <= max) return [text];

  const chunks = [];
  let cursor = 0;
  let openLang = null; // null = tidak sedang di dalam blok kode

  while (cursor < text.length) {
    const prefix = openLang !== null ? FENCE + openLang + '\n' : '';
    const suffixReserve = '\n'.length + FENCE.length;
    let budget = max - prefix.length - suffixReserve;
    if (budget < 64) budget = Math.max(64, max - prefix.length);

    const end = cursor + findBreakPoint(text.slice(cursor), budget);
    const body = text.slice(cursor, end);
    cursor = end;

    const toggled = countFences(body) % 2 === 1;
    const isOpenAfter = openLang !== null ? !toggled : toggled;

    let chunk = prefix + body;
    if (isOpenAfter) chunk += '\n' + FENCE;

    const trimmed = chunk.trim();
    if (trimmed) chunks.push(trimmed);

    if (isOpenAfter) {
      openLang = openLang !== null ? openLang : lastFenceLang(body);
    } else {
      openLang = null;
    }
  }

  return chunks;
}

module.exports = { splitMessage, DISCORD_MAX_LENGTH, SAFE_LENGTH };
