'use strict';

/**
 * Router slash command + registrasi command ke Discord.
 */

const fs = require('fs');
const path = require('path');
const { MessageFlags } = require('discord.js');
const { errorEmbed } = require('../utils/embeds');

const COMMANDS_DIR = path.join(__dirname, '..', 'commands');

/** Muat semua command dari src/commands/*.js → Map<name, command> */
function loadCommands() {
  const commands = new Map();
  if (!fs.existsSync(COMMANDS_DIR)) return commands;

  for (const file of fs.readdirSync(COMMANDS_DIR).filter((f) => f.endsWith('.js'))) {
    const command = require(path.join(COMMANDS_DIR, file));
    if (!command || !command.data || typeof command.execute !== 'function') continue;
    commands.set(command.data.name, command);
  }
  return commands;
}

/** Daftarkan command ke Discord: guild target (instan) + global. */
async function registerCommands(client, { serverId = null } = {}, logger) {
  const body = [...client.commands.values()].map((c) => c.data.toJSON());
  if (body.length === 0) return { guild: 0, global: 0 };

  let guildCount = 0;
  let globalCount = 0;

  if (serverId) {
    try {
      const guild = client.guilds.cache.get(serverId) || await client.guilds.fetch(serverId);
      await guild.commands.set(body);
      guildCount = body.length;
      logger.info(`[slash] ${body.length} commands registered in ${guild.name} (instant)`);
    } catch (err) {
      logger.warn(`[slash] failed to register commands in guild ${serverId}: ${err?.message || err}`);
    }
  }

  try {
    await client.application.commands.set(body);
    globalCount = body.length;
    logger.info(`[slash] ${body.length} commands registered globally (~1h propagation)`);
  } catch (err) {
    logger.warn(`[slash] failed to register global commands: ${err?.message || err}`);
  }

  return { guild: guildCount, global: globalCount };
}

/** Handler interactionCreate untuk chat input command. */
function createSlashHandler({ commands, logger }) {
  return async function handleInteraction(interaction) {
    if (!interaction.isChatInputCommand?.()) return false;

    const command = commands.get(interaction.commandName);
    if (!command) {
      logger.warn(`[slash] unknown command: ${interaction.commandName}`);
      return false;
    }

    try {
      await command.execute(interaction, interaction.client.context);
      return true;
    } catch (err) {
      logger.error(`[slash] /${interaction.commandName} failed: ${err?.stack || err}`);

      const payload = {
        embeds: [errorEmbed('❌ Error', 'Command failed. Try again shortly.')],
        flags: MessageFlags.Ephemeral,
      };
      try {
        if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
        else await interaction.reply(payload);
      } catch (replyErr) {
        logger.warn(`[slash] failed to send error reply: ${replyErr?.code || replyErr?.message || replyErr}`);
      }
      return true;
    }
  };
}

module.exports = { loadCommands, registerCommands, createSlashHandler, COMMANDS_DIR };
