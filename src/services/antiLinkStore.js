'use strict';

/**
 * Penyimpan konfigurasi Anti-Link (persisten ke JSON).
 * Struktur file:
 * {
 *   "version": 1,
 *   "guilds": {
 *     "<guildId>": {
 *       "action": "none" | "kick" | "ban",
 *       "exemptRoles": ["<roleId>", ...],
 *       "channels": { "<channelId>": true }
 *     }
 *   }
 * }
 * Penulisan atomik (tmp + rename) supaya file tidak pernah setengah jadi.
 */

const fs = require('fs');
const path = require('path');

const ACTIONS = new Set(['none', 'kick', 'ban']);
const DEFAULT_ACTION = 'none';

class AntiLinkStore {
  constructor({ filePath, logger = null }) {
    this.filePath = filePath;
    this.logger = logger;
    this.data = { version: 1, guilds: {} };
    this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.guilds && typeof parsed.guilds === 'object') {
        this.data = parsed;
      }
    } catch (err) {
      if (err.code === 'ENOENT') return; // belum pernah ada konfigurasi
      // file rusak: simpan sisinya, mulai bersih
      try {
        fs.renameSync(this.filePath, `${this.filePath}.corrupt`);
        this.logger?.warn?.(`[antilink] corrupt config moved to ${this.filePath}.corrupt`);
      } catch { /* abaikan */ }
    }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      this.logger?.error?.(`[antilink] failed to save config: ${err.message}`);
    }
  }

  _guild(guildId, create = false) {
    let g = this.data.guilds[guildId];
    if (!g && create) {
      g = { action: DEFAULT_ACTION, exemptRoles: [], channels: {} };
      this.data.guilds[guildId] = g;
    }
    return g;
  }

  /* ── channel ── */
  isEnabled(guildId, channelId) {
    const g = this._guild(guildId);
    return Boolean(g?.channels?.[channelId]);
  }

  setChannel(guildId, channelId, enabled) {
    const g = this._guild(guildId, true);
    if (enabled) g.channels[channelId] = true;
    else delete g.channels[channelId];
    this._save();
    return Boolean(enabled);
  }

  listChannels(guildId) {
    const g = this._guild(guildId);
    return Object.keys(g?.channels ?? {});
  }

  /* ── aksi moderasi ── */
  getAction(guildId) {
    const g = this._guild(guildId);
    const action = g?.action;
    return ACTIONS.has(action) ? action : DEFAULT_ACTION;
  }

  setAction(guildId, action) {
    if (!ACTIONS.has(action)) return false;
    const g = this._guild(guildId, true);
    g.action = action;
    this._save();
    return true;
  }

  /* ── role pengecualian ── */
  getExemptRoles(guildId) {
    const g = this._guild(guildId);
    return Array.isArray(g?.exemptRoles) ? [...g.exemptRoles] : [];
  }

  addExemptRole(guildId, roleId) {
    const g = this._guild(guildId, true);
    if (!Array.isArray(g.exemptRoles)) g.exemptRoles = [];
    if (!g.exemptRoles.includes(roleId)) g.exemptRoles.push(roleId);
    this._save();
    return true;
  }

  removeExemptRole(guildId, roleId) {
    const g = this._guild(guildId);
    if (!g || !Array.isArray(g.exemptRoles)) return false;
    const before = g.exemptRoles.length;
    g.exemptRoles = g.exemptRoles.filter((id) => id !== roleId);
    if (g.exemptRoles.length === before) return false;
    this._save();
    return true;
  }

  hasExemptRole(guildId, roleIds = []) {
    const exempt = this._guild(guildId)?.exemptRoles;
    if (!Array.isArray(exempt) || exempt.length === 0) return false;
    return roleIds.some((id) => exempt.includes(id));
  }
}

module.exports = { AntiLinkStore, ACTIONS, DEFAULT_ACTION };
