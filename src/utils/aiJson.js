'use strict';

/**
 * Pengambil JSON dari balasan AI yang (sering) dibungkus teks atau code fence.
 */

/** Ambil objek JSON pertama yang valid dari sebuah string. */
function extractJson(text) {
  if (typeof text !== 'string') return null;
  const raw = text.trim();
  if (!raw) return null;

  // 1. langsung parse
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') return parsed;
  } catch { /* lanjut */ }

  // 2. buang code fence
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      const parsed = JSON.parse(fenced[1].trim());
      if (parsed && typeof parsed === 'object') return parsed;
    } catch { /* lanjut */ }
  }

  // 3. cari blok { ... } terluar
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start !== -1 && end > start) {
    const slice = raw.slice(start, end + 1);
    try {
      const parsed = JSON.parse(slice);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch { /* lanjut */ }
  }

  return null;
}

/**
 * Panggil AI dan kembalikan objek JSON-nya.
 * @throws {Error} bila balasan bukan JSON yang bisa dibaca
 */
async function askJson(aiService, { system, user }) {
  const result = await aiService.chat([
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]);

  const parsed = extractJson(result.content);
  if (!parsed) {
    const err = new Error('AI did not return valid JSON.');
    err.code = 'AI_INVALID_JSON';
    err.preview = result.content.slice(0, 200);
    throw err;
  }
  return parsed;
}

module.exports = { extractJson, askJson };
