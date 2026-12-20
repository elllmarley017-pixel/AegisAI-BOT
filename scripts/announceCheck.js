'use strict';

/**
 * Announcement check: simulasi penuh announcementHandler tanpa koneksi Discord.
 * Jalankan: npm run announcecheck
 */
const { PermissionFlagsBits } = require('discord.js');
const createAnnouncementHandler = require('../src/handlers/announcementHandler');
const {
  ANNOUNCEMENT_ROLE_ID, ANNOUNCEMENT_TEXT_LIMIT, ANNOUNCEMENT_MENTIONS, buildAnnouncement,
} = require('../src/handlers/announcementHandler');

const BOT_ID = '111111111111111111';
const GUILD_ID = '333333333333333333';
const TARGET_ID = '555555555555555555';
const OTHER_GUILD_CHANNEL = '666666666666666666';
const MISSING_ID = '777777777777777777';

const logger = { info() {}, warn() {}, error() {}, debug() {} };
let replies = [];
let delivered = [];
let permMode = true; // true = semua permission ada, array = daftar permission yang HILANG

function perms(all = true) {
  return {
    has: (flag) => {
      if (all === true) return true;
      return !all.includes(flag);
    },
  };
}

function makeTargetChannel(id = TARGET_ID, guildId = GUILD_ID, perm = true) {
  return {
    id, guildId,
    isTextBased: () => true,
    permissionsFor: () => (perm === true ? perms(true) : perms(perm)),
    send: async (payload) => { delivered.push({ id, payload }); return { id: 'm' }; },
  };
}

function makeMessage({ content, hasRole = true, guild = true, bot = false }) {
  const cache = new Map();
  cache.set(TARGET_ID, makeTargetChannel(TARGET_ID, GUILD_ID, permMode));
  cache.set(OTHER_GUILD_CHANNEL, makeTargetChannel(OTHER_GUILD_CHANNEL, '999999999999999999'));

  const msg = {
    id: 'cmd', system: false, content,
    channelId: '888888888888888888',
    guildId: GUILD_ID,
    author: { id: '222222222222222222', bot, tag: `user#${bot ? 'BOT' : '0001'}` },
    guild: guild ? { id: GUILD_ID, channels: { cache } } : null,
    member: guild ? { roles: { cache: { has: (id) => hasRole && id === ANNOUNCEMENT_ROLE_ID } } } : null,
    reply: async (o) => { replies.push(o.content); return { id: 'r' }; },
  };
  return msg;
}

(async () => {
  const targets = new Map([
    [TARGET_ID, makeTargetChannel()],
    [OTHER_GUILD_CHANNEL, makeTargetChannel(OTHER_GUILD_CHANNEL, '999999999999999999')],
  ]);
  const client = {
    user: { id: BOT_ID },
    channels: { fetch: async (id) => targets.get(id) || null },
  };
  const handle = createAnnouncementHandler({ client, logger });
  const r = {};
  const reset = () => { replies = []; delivered = []; };

  /* 1. bukan mention bot -> bukan announcement */
  reset();
  r.bukanMentionDilewati = (await handle(makeMessage({ content: 'halo semua' }))) === false;

  /* 2. mention tanpa #channel -> dilewati ke AI */
  reset();
  r.tanpaChannelDilewati = (await handle(makeMessage({ content: `<@${BOT_ID}> Jelaskan JavaScript` }))) === false;

  /* 3. author bot -> dilewati */
  reset();
  r.authorBotDilewati = (await handle(makeMessage({ content: `<@${BOT_ID}> <#${TARGET_ID}> halo`, bot: true }))) === false;

  /* 4. tanpa role -> ditolak, tidak ada pengiriman */
  reset();
  const handled4 = await handle(makeMessage({ content: `<@${BOT_ID}> <#${TARGET_ID}> rahasia`, hasRole: false }));
  r.tanpaRoleDitolak = handled4 === true && delivered.length === 0
    && replies.some((m) => /Access denied/.test(m) && m.includes(ANNOUNCEMENT_ROLE_ID));

  /* 5. role ada + valid -> terkirim dengan format & allowedMentions tepat */
  reset();
  await handle(makeMessage({ content: `<@!${BOT_ID}> <#${TARGET_ID}> Server maintenance malam ini jam 22:00 WIB.` }));
  const d = delivered[0];
  r.terkirimKeChannelTujuan = delivered.length === 1 && d.id === TARGET_ID;
  r.formatTepat = d && d.payload.content ===
    `# ANNOUNCEMENT 📢\n\nFrom: <@&${ANNOUNCEMENT_ROLE_ID}>\n\n"Server maintenance malam ini jam 22:00 WIB."\n\n@everyone`;
  r.allowedMentionsTepat = d
    && JSON.stringify(d.payload.allowedMentions.parse) === JSON.stringify(['everyone'])
    && JSON.stringify(d.payload.allowedMentions.roles) === JSON.stringify([ANNOUNCEMENT_ROLE_ID])
    && JSON.stringify(d.payload.allowedMentions.users) === JSON.stringify([]);
  r.konfirmasiTerkirim = replies.some((m) => /Announcement sent/.test(m));
  r.muatMentionEveryone = d && d.payload.content.includes('@everyone');

  /* 6. teks kosong */
  reset();
  await handle(makeMessage({ content: `<@${BOT_ID}> <#${TARGET_ID}>` }));
  r.teksKosongDitolak = delivered.length === 0 && replies.some((m) => /empty/i.test(m));

  /* 7. teks terlalu panjang */
  reset();
  await handle(makeMessage({ content: `<@${BOT_ID}> <#${TARGET_ID}> ` + 'a'.repeat(ANNOUNCEMENT_TEXT_LIMIT + 5) }));
  r.teksKepanjanganDitolak = delivered.length === 0 && replies.some((m) => /too long/i.test(m));

  /* 8. channel tidak ditemukan */
  reset();
  await handle(makeMessage({ content: `<@${BOT_ID}> <#${MISSING_ID}> halo` }));
  r.channelTidakAdaDitolak = delivered.length === 0 && replies.some((m) => /not found/i.test(m));

  /* 9. channel beda server */
  reset();
  await handle(makeMessage({ content: `<@${BOT_ID}> <#${OTHER_GUILD_CHANNEL}> halo` }));
  r.bedaServerDitolak = delivered.length === 0 && replies.some((m) => /must be on this server/i.test(m));

  /* 10. permission kurang (Mention Everyone) */
  reset();
  permMode = [PermissionFlagsBits.MentionEveryone];
  await handle(makeMessage({ content: `<@${BOT_ID}> <#${TARGET_ID}> halo` }));
  r.permissionKurangDilaporkan = delivered.length === 0 && replies.some((m) => /Mention Everyone/.test(m));

  /* 11. permission kurang (Send Messages + View Channel) */
  reset();
  permMode = [PermissionFlagsBits.SendMessages, PermissionFlagsBits.ViewChannel];
  await handle(makeMessage({ content: `<@${BOT_ID}> <#${TARGET_ID}> halo` }));
  r.duaPermissionKurangDilaporkan = delivered.length === 0
    && replies.some((m) => /View Channel/.test(m) && /Send Messages/.test(m));
  permMode = true;

  /* 12. DM (tanpa guild/member) -> ditolak, bukan bypass */
  reset();
  await handle(makeMessage({ content: `<@${BOT_ID}> <#${TARGET_ID}> halo`, guild: false }));
  r.dmDitolak = delivered.length === 0 && replies.some((m) => /Access denied/.test(m));

  /* 13. mention role lain di teks tidak ikut ter-ping */
  reset();
  await handle(makeMessage({ content: `<@${BOT_ID}> <#${TARGET_ID}> tes <@&999> dan <@123>` }));
  r.mentionLainTidakDiizinkan = JSON.stringify(delivered[0].payload.allowedMentions.roles) === JSON.stringify([ANNOUNCEMENT_ROLE_ID])
    && JSON.stringify(delivered[0].payload.allowedMentions.users) === JSON.stringify([]);

  /* 14. batas teks dihitung dari template */
  r.batasTeksAkurat = buildAnnouncement('x'.repeat(ANNOUNCEMENT_TEXT_LIMIT)).length === 2000;

  const failed = Object.entries(r).filter(([, v]) => !v).map(([k]) => k);
  for (const [k, v] of Object.entries(r)) console.log(`  ${v ? 'ok  ' : 'FAIL'} ${k}`);
  console.log(`\nannouncement text limit: ${ANNOUNCEMENT_TEXT_LIMIT} chars`);
  console.log(failed.length === 0 ? 'all announcement scenarios passed' : `failed: ${failed.join(', ')}`);
  process.exit(failed.length === 0 ? 0 : 1);
})();
