'use strict';
// Diagnostik: daftar guild yang diikuti bot + cek SERVER_ID.
require('dotenv').config();
const { Client, GatewayIntentBits, Events } = require('discord.js');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const target = String(process.env.SERVER_ID || '').trim();

client.once(Events.ClientReady, () => {
  console.log(`login: ${client.user.tag}`);
  console.log(`guilds joined: ${client.guilds.cache.size}`);
  for (const g of client.guilds.cache.values()) {
    console.log(`  ${g.id}  ${g.name}  (${g.memberCount} members)${g.id === target ? '  <- SERVER_ID' : ''}`);
  }
  if (target && !client.guilds.cache.has(target)) {
    console.log(`SERVER_ID ${target} NOT in the list -> bot is not invited to that server yet.`);
  }
  client.destroy();
});

client.login(process.env.DISCORD_TOKEN).catch((e) => { console.error('login failed:', e.message); process.exit(1); });
