'use strict';

/**
 * Registrasi slash command manual tanpa menjalankan bot.
 * Jalankan: npm run deploy
 */

require('dotenv').config();

const { REST, Routes } = require('discord.js');
const { loadCommands } = require('../src/handlers/slashCommandHandler');

(async () => {
  const token = String(process.env.DISCORD_TOKEN || '').trim();
  const serverId = String(process.env.SERVER_ID || '').trim();
  if (!token) {
    console.error('DISCORD_TOKEN is empty.');
    process.exit(1);
  }

  const body = [...loadCommands().values()].map((c) => c.data.toJSON());
  if (body.length === 0) {
    console.error('No commands found in src/commands.');
    process.exit(1);
  }

  const rest = new REST({ version: '10' }).setToken(token);

  try {
    const app = await rest.get(Routes.oauth2CurrentApplication());
    console.log(`application: ${app.name} (${app.id})`);

    if (serverId) {
      const data = await rest.put(Routes.applicationGuildCommands(app.id, serverId), { body });
      console.log(`registered in guild ${serverId}: ${data.length} commands (instant)`);
    }

    const global = await rest.put(Routes.applicationCommands(app.id), { body });
    console.log(`registered globally: ${global.length} commands (~1h propagation)`);
    console.log(`command: ${body.map((c) => '/' + c.name).join(', ')}`);
  } catch (err) {
    console.error(`deploy failed: ${err?.message || err}`);
    process.exit(1);
  }
})();
