'use strict';

require('dotenv').config();

const path = require('path');
const { Client, GatewayIntentBits, Partials, Events, ActivityType } = require('discord.js');

const { AIService } = require('./services/aiService');
const { ContextStore } = require('./services/contextStore');
const { RateLimiter } = require('./utils/rateLimiter');
const { createLogger } = require('./utils/logger');
const createMentionHandler = require('./handlers/mentionHandler');
const createAnnouncementHandler = require('./handlers/announcementHandler');
const createAntiLinkHandler = require('./handlers/antiLinkHandler');
const { AntiLinkStore } = require('./services/antiLinkStore');
const { VoiceManager } = require('./services/voiceManager');
const { loadCommands, registerCommands, createSlashHandler } = require('./handlers/slashCommandHandler');

const logger = createLogger({ level: process.env.LOG_LEVEL || 'info' });

/* ────────────────────────────  CONFIG  ──────────────────────────── */

class ConfigError extends Error {}

function readConfig(env) {
  const token = String(env.DISCORD_TOKEN || '').trim();
  if (!token) throw new ConfigError('DISCORD_TOKEN is empty. Set your bot token in .env.');
  if (/^\d{15,25}$/.test(token)) {
    throw new ConfigError(
      'DISCORD_TOKEN looks like a Snowflake ID (Client ID), not a Bot Token. ' +
      'Copy it from Developer Portal → Bot → Reset Token (three parts, dot separated).'
    );
  }

  const apiKey = String(env.AI_API_KEY || '').trim();
  if (!apiKey) throw new ConfigError('AI_API_KEY is empty. Set your Cent-AI key in .env.');

  const baseUrl = String(env.AI_BASE_URL || '').trim();
  if (!baseUrl) throw new ConfigError('AI_BASE_URL is empty. Example: https://api.cent-ai.dev/v1/chat/completions');
  try {
    const u = new URL(baseUrl);
    if (!/^https?:$/.test(u.protocol)) throw new Error('protocol');
  } catch {
    throw new ConfigError(`AI_BASE_URL is not a valid URL: ${baseUrl}`);
  }

  const model = String(env.AI_MODEL || '').trim();
  if (!model) throw new ConfigError('AI_MODEL is empty. Example: deepseek-v4.1-flash-uncensored');

  const serverId = String(env.SERVER_ID || '').trim();
  if (serverId && !/^\d{15,25}$/.test(serverId)) {
    throw new ConfigError('SERVER_ID must be a numeric Snowflake ID (17–20 digits).');
  }

  return {
    discordToken: token,
    serverId: serverId || null,
    aiApiKey: apiKey,
    aiBaseUrl: baseUrl,
    aiModel: model,
  };
}

/* ────────────────────────────  BOOTSTRAP  ──────────────────────────── */

async function main() {
  let config;
  try {
    config = readConfig(process.env);
  } catch (err) {
    if (err instanceof ConfigError) {
      logger.error(`Invalid config: ${err.message}`);
      process.exit(1);
    }
    throw err;
  }

  // Daftarkan kredensial agar tidak pernah tercetak di log
  logger.registerSecret(config.discordToken);
  logger.registerSecret(config.aiApiKey);

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.DirectMessages,
      GatewayIntentBits.GuildVoiceStates,
    ],
    partials: [Partials.Channel, Partials.Message],
  });

  const aiService = new AIService({
    apiKey: config.aiApiKey,
    baseUrl: config.aiBaseUrl,
    model: config.aiModel,
    logger,
  });

  const contextStore = new ContextStore();
  const rateLimiter = new RateLimiter();

  const handleMessage = createMentionHandler({
    client,
    aiService,
    contextStore,
    rateLimiter,
    logger,
  });

  // Dijalankan sebelum AI: perintah `@bot #channel <text>` tidak boleh ikut ke model
  const handleAnnouncement = createAnnouncementHandler({ client, logger });

  // ── Anti-Link ──
  const antiLinkStore = new AntiLinkStore({
    filePath: path.join(__dirname, '..', 'data', 'antilink.json'),
    logger,
  });
  const handleAntiLink = createAntiLinkHandler({ store: antiLinkStore, logger });

  // ── Voice ──
  const voiceManager = new VoiceManager({ client, logger });

  // ── Slash commands ──
  const commands = loadCommands();
  client.commands = commands;
  const handleInteraction = createSlashHandler({ commands, logger });
  client.context = { client, aiService, contextStore, rateLimiter, store: antiLinkStore, voiceManager, logger };

  /* ── event: siap ── */
  const onReady = async () => {
    logger.info(`Logged in as ${client.user.tag} (${client.user.id})`);
    logger.info(`Model AI: ${config.aiModel} @ ${aiService.endpoint}`);

    let activityText = 'mention me to chat';
    if (config.serverId) {
      const guild = client.guilds.cache.get(config.serverId);
      if (guild) {
        activityText = `di ${guild.name}`;
        logger.info(`Target server: ${guild.name} (${guild.id}) — ${guild.memberCount} members`);
      } else {
        logger.warn(`SERVER_ID ${config.serverId} not in guild cache. Bot may not be invited yet.`);
      }
    }

    client.user.setPresence({
      status: 'online',
      activities: [{ name: activityText, type: ActivityType.Listening }],
    });

    await registerCommands(client, { serverId: config.serverId }, logger);
  };

  const readyEvent = Events.ClientReady || 'ready';
  client.once(readyEvent, onReady);

  /* ── event: pesan ── */
  client.on(Events.MessageCreate, async (message) => {
    try {
      if (await handleAntiLink(message)) return;
      if (await handleAnnouncement(message)) return;
      await handleMessage(message);
    } catch (err) {
      logger.error(`[messageCreate] unhandled error: ${err?.stack || err}`);
    }
  });

  client.on(Events.InteractionCreate, (interaction) => {
    handleInteraction(interaction).catch((err) => {
      logger.error(`[interactionCreate] unhandled error: ${err?.stack || err}`);
    });
  });

  /* ── event: error & koneksi ── */
  client.on('error', (err) => logger.error(`[discord] client error: ${err?.message || err}`));
  client.on('warn', (msg) => logger.warn(`[discord] ${msg}`));

  client.on('shardDisconnect', (event, shardId) => {
    logger.warn(`[discord] shard ${shardId} disconnected (code ${event?.code}). Reconnecting…`);
  });
  client.on('shardReconnecting', (shardId) => logger.info(`[discord] shard ${shardId} reconnecting…`));
  client.on('shardResume', (shardId, replayed) => logger.info(`[discord] shard ${shardId} resumed (${replayed} events replayed)`));
  client.on('shardError', (err, shardId) => logger.error(`[discord] shard ${shardId} error: ${err?.message || err}`));
  client.on('invalidated', () => {
    logger.error('[discord] session invalidated (token revoked). Exiting.');
    shutdown(1);
  });

  /* ── pembersihan periodik ── */
  const sweeper = setInterval(() => {
    try {
      const gone = contextStore.sweep();
      rateLimiter.sweep();
      if (gone > 0) logger.debug(`[ctx] ${gone} expired contexts removed`);
    } catch (err) {
      logger.warn(`[sweeper] ${err?.message || err}`);
    }
  }, 5 * 60 * 1000);
  sweeper.unref();

  /* ── graceful shutdown ── */
  let shuttingDown = false;
  function shutdown(code = 0) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutting down…');
    clearInterval(sweeper);
    try { voiceManager.destroyAll(); } catch { /* sudah bersih */ }
    Promise.resolve()
      .then(() => client.destroy())
      .catch(() => {})
      .finally(() => process.exit(code));
  }

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  process.on('unhandledRejection', (reason) => {
    logger.error(`[process] unhandledRejection: ${reason?.stack || reason}`);
  });
  process.on('uncaughtException', (err) => {
    logger.error(`[process] uncaughtException: ${err?.stack || err}`);
    shutdown(1);
  });

  /* ── login ── */
  try {
    await client.login(config.discordToken);
  } catch (err) {
    const code = err?.code || '';
    if (/TokenInvalid|An invalid token/i.test(`${code} ${err?.message}`)) {
      logger.error('Login failed: invalid Discord token. Re-copy from Developer Portal → Bot → Reset Token.');
    } else if (code === 'ENOTFOUND' || code === 'ECONNREFUSED') {
      logger.error('Login failed: cannot reach the Discord gateway. Check your connection.');
    } else {
      logger.error(`Login failed: ${err?.message || err}`);
    }
    process.exit(1);
  }
}

function start() {
  main().catch((err) => {
    logger.error(`Fatal: ${err?.stack || err}`);
    process.exit(1);
  });
}

if (require.main === module) start();

module.exports = { readConfig, ConfigError, main, start };
