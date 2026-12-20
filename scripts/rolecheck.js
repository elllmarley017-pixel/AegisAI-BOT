'use strict';
// Diagnostik: cari role announcement di guild yang diikuti bot + cek permission @everyone.
require('dotenv').config();
const { Client, GatewayIntentBits, Events, PermissionFlagsBits } = require('discord.js');
const { ANNOUNCEMENT_ROLE_ID } = require('../src/handlers/announcementHandler');

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, async () => {
  console.log(`login: ${client.user.tag}`);
  let found = false;

  for (const guild of client.guilds.cache.values()) {
    await guild.roles.fetch().catch(() => {});
    const role = guild.roles.cache.get(ANNOUNCEMENT_ROLE_ID);

    if (!role) {
      console.log(`  ${guild.id}  ${guild.name}  -> role ${ANNOUNCEMENT_ROLE_ID} NOT found`);
      continue;
    }
    found = true;

    const me = guild.members.me;
    const missingGuildLevel = [];
    if (!me.permissions.has(PermissionFlagsBits.ViewChannel)) missingGuildLevel.push('View Channel');
    if (!me.permissions.has(PermissionFlagsBits.SendMessages)) missingGuildLevel.push('Send Messages');
    if (!me.permissions.has(PermissionFlagsBits.MentionEveryone)) missingGuildLevel.push('Mention Everyone');

    console.log(`  ${guild.id}  ${guild.name}  -> role found: "${role.name}" (${role.members.size} members)`);
    console.log(`      bot permissions in guild: ${missingGuildLevel.length ? 'MISSING ' + missingGuildLevel.join(', ') : 'complete'}`);

    for (const ch of guild.channels.cache.values()) {
      if (!ch.isTextBased()) continue;
      const perms = ch.permissionsFor(client.user);
      if (!perms) continue;
      const bad = [];
      if (!perms.has(PermissionFlagsBits.ViewChannel)) bad.push('View Channel');
      if (!perms.has(PermissionFlagsBits.SendMessages)) bad.push('Send Messages');
      if (!perms.has(PermissionFlagsBits.MentionEveryone)) bad.push('Mention Everyone');
      if (bad.length === 0) console.log(`        #${ch.name} (${ch.id}) ready`);
    }
  }

  if (!found) console.log(`role ${ANNOUNCEMENT_ROLE_ID} not found in any guild the bot is in.`);
  client.destroy();
});

client.login(process.env.DISCORD_TOKEN).catch((e) => { console.error('login failed:', e.message); process.exit(1); });
