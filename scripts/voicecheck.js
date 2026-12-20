'use strict';

/**
 * Uji live voice: join -> cek Ready -> keluar. Reversible (bot hanya menempel beberapa detik).
 * Jalankan: npm run voicecheck
 */

require('dotenv').config();
const { Client, GatewayIntentBits, Events, PermissionFlagsBits } = require('discord.js');
const { VoiceManager } = require('../src/services/voiceManager');

const logger = { info: (m) => console.log(' ', m), warn: (m) => console.log(' !', m), error: (m) => console.log(' X', m), debug() {} };
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });

client.once(Events.ClientReady, async () => {
  const guild = client.guilds.cache.get(process.env.SERVER_ID) || client.guilds.cache.first();
  if (!guild) {
    console.log('bot is not in any guild');
    client.destroy();
    return;
  }

  const channel = guild.channels.cache.find((c) => c.isVoiceBased()
    && c.permissionsFor(client.user)?.has(PermissionFlagsBits.Connect));
  if (!channel) {
    console.log('no connectable voice channel found');
    client.destroy();
    return;
  }

  console.log(`target: #${channel.name} (${channel.id}) · members before: ${channel.members.size}`);

  const vm = new VoiceManager({ client, logger });
  try {
    await vm.join({ guild, channel, notifyChannel: null });
    await new Promise((r) => setTimeout(r, 4000));
    console.log(`  after join: active=${vm.isActive(guild.id)}, members=${channel.members.size}`);
    vm.destroyAll();
    console.log('left cleanly.');
  } catch (err) {
    console.log(`JOIN FAILED: ${err.message}`);
    process.exitCode = 1;
  }
  client.destroy();
});

client.login(process.env.DISCORD_TOKEN).catch((e) => { console.error('login failed:', e.message); process.exit(1); });
