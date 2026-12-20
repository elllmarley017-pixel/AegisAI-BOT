'use strict';

/**
 * Penyimpan riwayat percakapan.
 * Kunci = `${userId}:${channelId}` sehingga percakapan antar pengguna
 * maupun antar channel tidak pernah tercampur.
 *
 * Batas penyimpanan adalah bagian dari struktur store, bukan setting:
 *   HISTORY_LIMIT   jumlah pesan maksimum yang dikirim balik sebagai konteks
 *   CONTEXT_TTL_MS  konteks idle dianggap selesai dan dibuang
 *   MAX_CONTEXTS    batas jumlah percakapan aktif bersamaan
 */
const HISTORY_LIMIT = 12;
const CONTEXT_TTL_MS = 30 * 60 * 1000;
const MAX_CONTEXTS = 500;

class ContextStore {
  constructor() {
    this.store = new Map(); // key -> { messages: Array<{role, content}>, updatedAt }
  }

  static key(userId, channelId) {
    return `${userId}:${channelId}`;
  }

  _entry(userId, channelId, create = false) {
    const key = ContextStore.key(userId, channelId);
    let entry = this.store.get(key);

    if (entry && Date.now() - entry.updatedAt > CONTEXT_TTL_MS) {
      this.store.delete(key);
      entry = undefined;
    }
    if (!entry && create) {
      entry = { messages: [], updatedAt: Date.now() };
      this.store.set(key, entry);
      this._evictIfNeeded();
    }
    return { key, entry };
  }

  _evictIfNeeded() {
    // Map menjaga urutan insert -> yang paling depan paling lama tak dipakai
    while (this.store.size > MAX_CONTEXTS) {
      const oldest = this.store.keys().next().value;
      this.store.delete(oldest);
    }
  }

  /** @returns {Array<{role: string, content: string}>} salinan riwayat */
  getHistory(userId, channelId) {
    const { entry } = this._entry(userId, channelId);
    if (!entry || entry.messages.length === 0) return [];
    return entry.messages.map((m) => ({ role: m.role, content: m.content }));
  }

  /**
   * @param {Array<{role: string, content: string}>} messages
   */
  append(userId, channelId, messages) {
    if (!Array.isArray(messages) || messages.length === 0) return;

    const { entry } = this._entry(userId, channelId, true);
    for (const m of messages) {
      if (!m || typeof m.content !== 'string' || !m.content) continue;
      entry.messages.push({ role: m.role, content: m.content });
    }

    if (entry.messages.length > HISTORY_LIMIT) {
      entry.messages = entry.messages.slice(entry.messages.length - HISTORY_LIMIT);
    }
    // Riwayat harus dimulai dari 'user' agar format chat-completions valid
    while (entry.messages.length > 0 && entry.messages[0].role !== 'user') {
      entry.messages.shift();
    }
    entry.updatedAt = Date.now();
  }

  /** @returns {boolean} true bila ada konteks yang dihapus */
  reset(userId, channelId) {
    return this.store.delete(ContextStore.key(userId, channelId));
  }

  /** Hapus seluruh konteks milik satu pengguna di semua channel. */
  resetUser(userId) {
    let removed = 0;
    for (const key of [...this.store.keys()]) {
      if (key.startsWith(`${userId}:`)) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  /** Bersihkan entri kedaluwarsa. */
  sweep() {
    const now = Date.now();
    let removed = 0;
    for (const [key, entry] of this.store) {
      if (now - entry.updatedAt > CONTEXT_TTL_MS) {
        this.store.delete(key);
        removed++;
      }
    }
    return removed;
  }

  stats() {
    let messages = 0;
    for (const entry of this.store.values()) messages += entry.messages.length;
    return { contexts: this.store.size, messages, historyLimit: HISTORY_LIMIT };
  }
}

module.exports = { ContextStore, HISTORY_LIMIT, CONTEXT_TTL_MS, MAX_CONTEXTS };
