'use strict';

/**
 * Auto Voice: bot bergabung ke voice channel, bertahan 24 jam, lalu keluar.
 * Tidak ada reconnect otomatis — bila terputus/dikeluarkan, sesi selesai dan
 * notifikasi dikirim ke channel asal perintah.
 */

const { infoEmbed, warnEmbed } = require('../utils/embeds');
const { SAFE_MENTIONS } = require('../utils/mention');

const STAY_MS = 24 * 60 * 60 * 1000; // 24 jam
const READY_TIMEOUT_MS = 30_000;

class VoiceManager {
  constructor({ client, logger, voiceLib, stayMs = STAY_MS }) {
    this.client = client;
    this.logger = logger;
    // Bisa di-inject untuk testing; default memakai @discordjs/voice
    this.voice = voiceLib || require('@discordjs/voice');
    this.stayMs = stayMs;
    this.sessions = new Map(); // guildId -> { connection, channelId, notifyChannelId, timer, startedAt }
  }

  isActive(guildId) {
    return this.sessions.has(guildId);
  }

  getChannelId(guildId) {
    return this.sessions.get(guildId)?.channelId ?? null;
  }

  /**
   * @returns {Promise<{channelId: string, replaced: string|null}>}
   */
  async join({ guild, channel, notifyChannel }) {
    const replaced = this.isActive(guild.id) ? this.getChannelId(guild.id) : null;
    if (replaced) this._teardown(guild.id, 'replaced by a new channel', false);

    const connection = this.voice.joinVoiceChannel({
      channelId: channel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfMute: true,
      selfDeaf: true,
    });

    // 'error' wajib punya listener — tanpa ini proses bisa crash
    connection.on('error', (err) => {
      this.logger.error(`[voice] connection error in guild ${guild.id}: ${err?.message || err}`);
    });

    try {
      await this.voice.entersState(connection, this.voice.VoiceConnectionStatus.Ready, READY_TIMEOUT_MS);
    } catch (err) {
      try { connection.destroy(); } catch { /* sudah mati */ }
      this.logger.warn(`[voice] failed to join voice channel ${channel.id}: ${err?.message || err}`);
      throw new Error('Failed to connect to the voice channel (timeout or no access).');
    }

    const session = {
      connection,
      channelId: channel.id,
      notifyChannelId: notifyChannel?.id ?? null,
      startedAt: Date.now(),
      timer: null,
    };

    // Terputus / dikeluarkan -> sesi selesai, tanpa reconnect
    connection.on(this.voice.VoiceConnectionStatus.Disconnected, () => {
      this._teardown(guild.id, 'disconnected or kicked from the voice channel', true);
    });
    connection.on(this.voice.VoiceConnectionStatus.Destroyed, () => {
      const s = this.sessions.get(guild.id);
      if (s && s.connection === connection) this._teardown(guild.id, 'connection closed', false);
    });

    session.timer = setTimeout(() => {
      this._teardown(guild.id, '24 hours elapsed', true);
    }, this.stayMs);
    session.timer.unref?.();

    this.sessions.set(guild.id, session);
    this.logger.info(`[voice] joined voice channel ${channel.id} in guild ${guild.id} (${this.stayMs / 3600000}h)`);
    return { channelId: channel.id, replaced };
  }

  /** Keluar dari voice channel secara manual. */
  leave(guildId, reason = 'requested') {
    return this._teardown(guildId, reason, true);
  }

  /** Bersihkan semua koneksi (shutdown). */
  destroyAll() {
    for (const guildId of [...this.sessions.keys()]) {
      this._teardown(guildId, 'bot shutting down', false);
    }
  }

  _teardown(guildId, reason, notify) {
    const session = this.sessions.get(guildId);
    if (!session) return false;

    this.sessions.delete(guildId);
    if (session.timer) clearTimeout(session.timer);
    try { session.connection.destroy(); } catch { /* sudah destroy */ }

    this.logger.info(`[voice] left voice channel ${session.channelId} in guild ${guildId}: ${reason}`);
    if (notify) {
      const embed = warnEmbed('🔌 Auto Voice', `Disconnected from <#${session.channelId}>.\nReason: ${reason}.`)
        .addFields({ name: 'Status', value: 'No auto-reconnect.', inline: false });
      this._notify(session.notifyChannelId, embed);
    }
    return true;
  }

  async _notify(channelId, embed) {
    if (!channelId) return;
    try {
      const channel = this.client.channels.cache?.get?.(channelId)
        || await this.client.channels.fetch(channelId);
      if (!channel?.send) return;
      const sent = await channel.send({ embeds: [embed], allowedMentions: SAFE_MENTIONS });
      const timer = setTimeout(() => { sent?.delete?.().catch?.(() => {}); }, 15000);
      timer.unref?.();
    } catch (err) {
      this.logger.warn(`[voice] failed to notify ${channelId}: ${err?.code || err?.message || err}`);
    }
  }
}

module.exports = { VoiceManager, STAY_MS, READY_TIMEOUT_MS };
module.exports.default = VoiceManager;
module.exports.infoEmbed = infoEmbed;
