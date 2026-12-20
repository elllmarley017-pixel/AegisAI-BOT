'use strict';

/**
 * Feature check: Anti-Link, Voice Status, Auto Voice, slash router.
 * Tanpa koneksi Discord — semua objek di-mock.
 * Jalankan: npm run featurecheck
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { PermissionFlagsBits } = require('discord.js');

const { AntiLinkStore } = require('../src/services/antiLinkStore');
const createAntiLinkHandler = require('../src/handlers/antiLinkHandler');
const { containsLink, isExempt } = require('../src/handlers/antiLinkHandler');
const voicestatus = require('../src/commands/voicestatus');
const onvoice = require('../src/commands/onvoice');
const antilinkCmd = require('../src/commands/antilink');
const { loadCommands, createSlashHandler } = require('../src/handlers/slashCommandHandler');

const logger = { info() {}, warn() {}, error() {}, debug() {} };

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`FAIL  ${name}\n      ${err.message}`);
    process.exitCode = 1;
  }
}

/* ── helper mock ── */
function perms(list) {
  return { has: (flag) => list.includes(flag) };
}

function makeMember({ permList = [], roles = [], kickable = true, bannable = true } = {}) {
  const calls = { kick: 0, ban: 0 };
  return {
    calls,
    permissions: perms(permList),
    roles: { cache: new Map(roles.map((r) => [r, {}])) },
    kickable,
    bannable,
    kick: async () => { calls.kick++; },
    ban: async () => { calls.ban++; },
  };
}

function makeAntiLinkMessage({ content, member, bot = false, deleteError = null }) {
  const state = { deleted: false, notices: [] };
  return {
    state,
    guildId: 'g1',
    channelId: 'c1',
    system: false,
    content,
    author: { id: 'u1', bot, tag: 'user#0001' },
    member,
    delete: async () => {
      if (deleteError) throw deleteError;
      state.deleted = true;
    },
    channel: { send: async (p) => { state.notices.push(p); return { delete: async () => {} }; } },
  };
}

function makeInteraction({ permList = [], channel, text = null, state = null, role = null } = {}) {
  const captured = { reply: null, followUp: null, editReply: null, deferred: false };
  const interaction = {
    captured,
    guildId: 'g1',
    user: { tag: 'admin#0001' },
    memberPermissions: perms(permList),
    replied: false,
    deferred: false,
    channel: { id: 'notify-channel' },
    options: {
      getChannel: () => channel,
      getString: (name) => (name === 'text' ? text : state),
      getRole: () => role,
    },
    reply: async (p) => { captured.reply = p; interaction.replied = true; },
    followUp: async (p) => { captured.followUp = p; },
    deferReply: async () => { captured.deferred = true; interaction.deferred = true; },
    editReply: async (p) => { captured.editReply = p; },
  };
  return interaction;
}

function embedText(payload) {
  const e = payload?.embeds?.[0];
  if (!e) return '';
  const json = typeof e.toJSON === 'function' ? e.toJSON() : e;
  return JSON.stringify(json);
}

(async () => {
  /* ───────────── Anti-Link: deteksi link ───────────── */
  await test('link: URL, www, discord invite, bare domain detected', () => {
    for (const s of [
      'cek https://contoh.com ya',
      'www.google.com',
      'join discord.gg/abc123',
      'kunjungi example.org/path',
      'http://bit.ly/xyz',
      'main di gameku.id',
    ]) assert.ok(containsLink(s), `should be detected: ${s}`);
  });

  await test('link: plain text has no false positives', () => {
    for (const s of ['halo semua', 'harga 1.500.000 rupiah', 'v1.2.3 release', 'a.b', 'jam 20.30 WIB', 'kode: x = 1.5']) {
      assert.ok(!containsLink(s), `should not be detected: ${s}`);
    }
  });

  /* ───────────── Anti-Link: store persisten ───────────── */
  const tmpFile = path.join(os.tmpdir(), `antilink-test-${Date.now()}.json`);

  await test('store: setChannel/isEnabled persisted and reloaded', () => {
    const s1 = new AntiLinkStore({ filePath: tmpFile, logger });
    s1.setChannel('g1', 'c1', true);
    s1.setAction('g1', 'kick');
    s1.addExemptRole('g1', 'r1');

    const raw = JSON.parse(fs.readFileSync(tmpFile, 'utf8'));
    assert.strictEqual(raw.guilds.g1.channels.c1, true);
    assert.strictEqual(raw.guilds.g1.action, 'kick');

    const s2 = new AntiLinkStore({ filePath: tmpFile, logger });
    assert.strictEqual(s2.isEnabled('g1', 'c1'), true);
    assert.strictEqual(s2.getAction('g1'), 'kick');
    assert.ok(s2.getExemptRoles('g1').includes('r1'));
    assert.strictEqual(s2.isEnabled('g1', 'c2'), false);
    assert.strictEqual(s2.getAction('g-unknown'), 'none');
  });

  await test('store: channel off removes entry, invalid action rejected', () => {
    const s = new AntiLinkStore({ filePath: tmpFile, logger });
    s.setChannel('g1', 'c1', false);
    assert.strictEqual(s.isEnabled('g1', 'c1'), false);
    assert.strictEqual(s.setAction('g1', 'nuke'), false);
    assert.strictEqual(s.getAction('g1'), 'kick');
    assert.strictEqual(s.removeExemptRole('g1', 'r1'), true);
    assert.strictEqual(s.removeExemptRole('g1', 'r1'), false);
  });

  await test('store: corrupt file does not crash, moved to .corrupt', () => {
    const bad = path.join(os.tmpdir(), `antilink-bad-${Date.now()}.json`);
    fs.writeFileSync(bad, '{bukan json');
    const s = new AntiLinkStore({ filePath: bad, logger });
    assert.strictEqual(s.isEnabled('g1', 'c1'), false);
    assert.ok(fs.existsSync(`${bad}.corrupt`));
  });

  /* ───────────── Anti-Link: handler ───────────── */
  const store = new AntiLinkStore({ filePath: tmpFile, logger });
  store.setChannel('g1', 'c1', true);
  store.setAction('g1', 'none');
  store.addExemptRole('g1', 'exempt-role');
  const handleAntiLink = createAntiLinkHandler({ store, logger });

  await test('handler: disabled channel ignored', async () => {
    const msg = makeAntiLinkMessage({ content: 'https://contoh.com', member: makeMember() });
    msg.channelId = 'c-off';
    assert.strictEqual(await handleAntiLink(msg), false);
    assert.strictEqual(msg.state.deleted, false);
  });

  await test('handler: link in active channel deleted + notice sent', async () => {
    const msg = makeAntiLinkMessage({ content: 'cek https://contoh.com', member: makeMember() });
    assert.strictEqual(await handleAntiLink(msg), true);
    assert.strictEqual(msg.state.deleted, true);
    assert.strictEqual(msg.state.notices.length, 1);
    assert.ok(/Anti-Link/.test(embedText(msg.state.notices[0])));
  });

  await test('handler: message without link untouched', async () => {
    const msg = makeAntiLinkMessage({ content: 'halo semua', member: makeMember() });
    assert.strictEqual(await handleAntiLink(msg), false);
    assert.strictEqual(msg.state.deleted, false);
  });

  await test('handler: other bots ignored', async () => {
    const msg = makeAntiLinkMessage({ content: 'https://contoh.com', member: makeMember(), bot: true });
    assert.strictEqual(await handleAntiLink(msg), false);
    assert.strictEqual(msg.state.deleted, false);
  });

  await test('handler: Administrator & ManageMessages exempt', async () => {
    const admin = makeAntiLinkMessage({ content: 'https://contoh.com', member: makeMember({ permList: [PermissionFlagsBits.Administrator] }) });
    assert.strictEqual(await handleAntiLink(admin), false);
    assert.strictEqual(admin.state.deleted, false);

    const mod = makeAntiLinkMessage({ content: 'https://contoh.com', member: makeMember({ permList: [PermissionFlagsBits.ManageMessages] }) });
    assert.strictEqual(await handleAntiLink(mod), false);
    assert.strictEqual(mod.state.deleted, false);
  });

  await test('handler: exempt role skipped', async () => {
    const msg = makeAntiLinkMessage({ content: 'https://contoh.com', member: makeMember({ roles: ['exempt-role'] }) });
    assert.strictEqual(await handleAntiLink(msg), false);
    assert.strictEqual(msg.state.deleted, false);
    assert.strictEqual(isExempt(makeMember({ roles: ['other'] }), store, 'g1'), false);
  });

  await test('handler: kick action applied', async () => {
    store.setAction('g1', 'kick');
    const member = makeMember();
    const msg = makeAntiLinkMessage({ content: 'https://contoh.com', member });
    assert.strictEqual(await handleAntiLink(msg), true);
    assert.strictEqual(msg.state.deleted, true);
    assert.strictEqual(member.calls.kick, 1);
    assert.ok(/kicked/.test(embedText(msg.state.notices[0])));
  });

  await test('handler: ban action applied', async () => {
    store.setAction('g1', 'ban');
    const member = makeMember();
    const msg = makeAntiLinkMessage({ content: 'https://contoh.com', member });
    assert.strictEqual(await handleAntiLink(msg), true);
    assert.strictEqual(member.calls.ban, 1);
    assert.ok(/banned/.test(embedText(msg.state.notices[0])));
    store.setAction('g1', 'none');
  });

  await test('handler: target not kickable -> failure reported, no crash', async () => {
    store.setAction('g1', 'kick');
    const member = makeMember({ kickable: false });
    const msg = makeAntiLinkMessage({ content: 'https://contoh.com', member });
    assert.strictEqual(await handleAntiLink(msg), true);
    assert.strictEqual(member.calls.kick, 0);
    assert.ok(/Failed/.test(embedText(msg.state.notices[0])));
    store.setAction('g1', 'none');
  });

  await test('handler: delete failure (50013) still reports and punishes', async () => {
    store.setAction('g1', 'kick');
    const member = makeMember();
    const msg = makeAntiLinkMessage({
      content: 'https://contoh.com', member,
      deleteError: Object.assign(new Error('Missing Permissions'), { code: 50013 }),
    });
    assert.strictEqual(await handleAntiLink(msg), true);
    assert.strictEqual(msg.state.deleted, false);
    assert.strictEqual(member.calls.kick, 1);
    assert.ok(/delete failed/i.test(embedText(msg.state.notices[0])));
    store.setAction('g1', 'none');
  });

  /* ───────────── /antilink command ───────────── */
  await test('/antilink: denied without permission', async () => {
    const ch = { id: 'c1', guildId: 'g1', isTextBased: () => true };
    const i = makeInteraction({ permList: [], channel: ch, state: 'on' });
    await antilinkCmd.execute(i, { store, logger });
    assert.ok(/Access denied/.test(embedText(i.captured.reply)));
  });

  await test('/antilink: admin enables channel + sets action', async () => {
    const ch = { id: 'c9', guildId: 'g1', isTextBased: () => true };
    const i = makeInteraction({ permList: [PermissionFlagsBits.ManageGuild], channel: ch, state: 'on', role: { id: 'r9' } });
    const localStore = new AntiLinkStore({ filePath: path.join(os.tmpdir(), `al-${Date.now()}.json`), logger });
    i.options.getString = (name) => (name === 'state' ? 'on' : 'ban');
    await antilinkCmd.execute(i, { store: localStore, logger });
    assert.strictEqual(localStore.isEnabled('g1', 'c9'), true);
    assert.strictEqual(localStore.getAction('g1'), 'ban');
    assert.ok(localStore.getExemptRoles('g1').includes('r9'));
    assert.ok(/Anti-Link enabled/.test(embedText(i.captured.reply)));
  });

  await test('/antilink: cross-guild channel rejected', async () => {
    const ch = { id: 'c1', guildId: 'g-other', isTextBased: () => true };
    const i = makeInteraction({ permList: [PermissionFlagsBits.Administrator], channel: ch, state: 'on' });
    await antilinkCmd.execute(i, { store, logger });
    assert.ok(/Invalid channel/.test(embedText(i.captured.reply)));
  });

  /* ───────────── /voicestatus ───────────── */
  function voiceChannel({ members = 1, guildId = 'g1' } = {}) {
    return {
      id: 'v1',
      guildId,
      isVoiceBased: () => true,
      members: new Map(Array.from({ length: members }, (_, i) => [String(i), {}])),
      permissionsFor: () => perms([
        PermissionFlagsBits.SetVoiceChannelStatus,
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.Connect,
        PermissionFlagsBits.Speak,
      ]),
    };
  }

  function vsCtx(putImpl) {
    const calls = [];
    const client = {
      user: { id: 'bot' },
      rest: { put: async (url, opts) => { calls.push({ url, opts }); if (putImpl) return putImpl(url, opts); } },
    };
    return { client, logger, calls };
  }

  await test('/voicestatus: empty channel -> no request to Discord', async () => {
    const ctx = vsCtx();
    const ch = voiceChannel({ members: 0 });
    const i = makeInteraction({ permList: [PermissionFlagsBits.ManageChannels], channel: ch, text: 'Main bareng yuk' });
    await voicestatus.execute(i, ctx);
    assert.strictEqual(ctx.calls.length, 0);
    assert.ok(/Status not updated/i.test(embedText(i.captured.reply)));
    assert.ok(/No users in/.test(embedText(i.captured.reply)));
  });

  await test('/voicestatus: users present -> PUT /channels/{id}/voice-status', async () => {
    const ctx = vsCtx();
    const ch = voiceChannel({ members: 2 });
    const i = makeInteraction({ permList: [PermissionFlagsBits.ManageChannels], channel: ch, text: 'Mabar malam ini' });
    await voicestatus.execute(i, ctx);
    assert.strictEqual(ctx.calls.length, 1);
    assert.strictEqual(ctx.calls[0].url, '/channels/v1/voice-status');
    assert.deepStrictEqual(ctx.calls[0].opts.body, { status: 'Mabar malam ini' });
    assert.ok(/Voice status updated/.test(embedText(i.captured.reply)));
  });

  await test('/voicestatus: denied before any request', async () => {
    const ctx = vsCtx();
    const i = makeInteraction({ permList: [], channel: voiceChannel(), text: 'x' });
    await voicestatus.execute(i, ctx);
    assert.strictEqual(ctx.calls.length, 0);
    assert.ok(/Access denied/.test(embedText(i.captured.reply)));
  });

  await test('/voicestatus: text > 500 chars rejected', async () => {
    const ctx = vsCtx();
    const i = makeInteraction({ permList: [PermissionFlagsBits.Administrator], channel: voiceChannel(), text: 'x'.repeat(501) });
    await voicestatus.execute(i, ctx);
    assert.strictEqual(ctx.calls.length, 0);
    assert.ok(/too long/i.test(embedText(i.captured.reply)));
  });

  await test('/voicestatus: 403 from Discord -> permission message', async () => {
    const ctx = vsCtx(() => { throw Object.assign(new Error('Missing Permissions'), { status: 403 }); });
    const i = makeInteraction({ permList: [PermissionFlagsBits.Administrator], channel: voiceChannel(), text: 'halo' });
    await voicestatus.execute(i, ctx);
    assert.ok(/lacks/i.test(embedText(i.captured.reply)));
  });

  await test('/voicestatus: 429 from Discord -> rate limit message', async () => {
    const ctx = vsCtx(() => { throw Object.assign(new Error('Too Many Requests'), { status: 429 }); });
    const i = makeInteraction({ permList: [PermissionFlagsBits.Administrator], channel: voiceChannel(), text: 'halo' });
    await voicestatus.execute(i, ctx);
    assert.ok(/rate limit/i.test(embedText(i.captured.reply)));
  });

  /* ───────────── /onvoice ───────────── */
  await test('/onvoice: join called + success embed', async () => {
    let joined = null;
    const ctx = {
      client: { user: { id: 'bot' } },
      logger,
      voiceManager: { join: async (args) => { joined = args; return { channelId: 'v1', replaced: null }; } },
    };
    const i = makeInteraction({ permList: [PermissionFlagsBits.ManageChannels], channel: voiceChannel() });
    i.guild = { id: 'g1' };
    await onvoice.execute(i, ctx);
    assert.ok(joined && joined.channel.id === 'v1');
    assert.ok(i.captured.deferred);
    assert.ok(/joins/i.test(embedText(i.captured.editReply)));
    assert.ok(/24 hours/i.test(embedText(i.captured.editReply)));
  });

  await test('/onvoice: join failure -> error embed, no crash', async () => {
    const ctx = {
      client: { user: { id: 'bot' } },
      logger,
      voiceManager: { join: async () => { throw new Error('Failed to connect to the voice channel.'); } },
    };
    const i = makeInteraction({ permList: [PermissionFlagsBits.Administrator], channel: voiceChannel() });
    i.guild = { id: 'g1' };
    await onvoice.execute(i, ctx);
    assert.ok(/Join failed/.test(embedText(i.captured.editReply)));
  });

  await test('/onvoice: denied without permission', async () => {
    const ctx = { client: { user: { id: 'bot' } }, logger, voiceManager: { join: async () => { throw new Error('must not be called'); } } };
    const i = makeInteraction({ permList: [], channel: voiceChannel() });
    i.guild = { id: 'g1' };
    await onvoice.execute(i, ctx);
    assert.ok(/Access denied/.test(embedText(i.captured.reply)));
  });

  await test('/onvoice: text channel rejected', async () => {
    const ctx = { client: { user: { id: 'bot' } }, logger, voiceManager: { join: async () => { throw new Error('must not be called'); } } };
    const textChannel = { id: 't1', guildId: 'g1', isVoiceBased: () => false };
    const i = makeInteraction({ permList: [PermissionFlagsBits.Administrator], channel: textChannel });
    i.guild = { id: 'g1' };
    await onvoice.execute(i, ctx);
    assert.ok(/Invalid channel/.test(embedText(i.captured.reply)));
  });

  /* ───────────── VoiceManager (mock voice lib) ───────────── */
  const { VoiceManager } = require('../src/services/voiceManager');

  function fakeVoiceLib() {
    const lib = {
      VoiceConnectionStatus: { Ready: 'ready', Disconnected: 'disconnected', Destroyed: 'destroyed' },
      joinCalls: [],
      joinVoiceChannel: (opts) => {
        lib.joinCalls.push(opts);
        const listeners = new Map();
        return {
          destroy: () => { lib.destroyed = (lib.destroyed || 0) + 1; },
          on: (event, cb) => { listeners.set(event, cb); },
          emit: (event) => listeners.get(event)?.(),
        };
      },
      entersState: async (conn) => conn,
    };
    return lib;
  }

  await test('VoiceManager: join stores session + 24h timer', async () => {
    const voiceLib = fakeVoiceLib();
    const sent = [];
    const vm = new VoiceManager({
      client: { channels: { cache: new Map(), fetch: async () => ({ send: async (p) => { sent.push(p); return { delete: async () => {} }; } }) } },
      logger, voiceLib, stayMs: 60_000,
    });
    const res = await vm.join({ guild: { id: 'g1', voiceAdapterCreator: () => {} }, channel: { id: 'v1' }, notifyChannel: { id: 'notify' } });
    assert.strictEqual(res.channelId, 'v1');
    assert.strictEqual(vm.isActive('g1'), true);
    assert.strictEqual(voiceLib.joinCalls[0].channelId, 'v1');
    assert.strictEqual(voiceLib.joinCalls[0].selfDeaf, true);
    vm.destroyAll();
    assert.strictEqual(vm.isActive('g1'), false);
    assert.strictEqual(voiceLib.destroyed, 1);
  });

  await test('VoiceManager: disconnected -> destroy + notify, no reconnect', async () => {
    const voiceLib = fakeVoiceLib();
    const sent = [];
    const vm = new VoiceManager({
      client: { channels: { cache: new Map(), fetch: async () => ({ send: async (p) => { sent.push(p); return { delete: async () => {} }; } }) } },
      logger, voiceLib, stayMs: 60_000,
    });
    let conn = null;
    const origJoin = voiceLib.joinVoiceChannel;
    voiceLib.joinVoiceChannel = (opts) => { conn = origJoin(opts); return conn; };

    await vm.join({ guild: { id: 'g1', voiceAdapterCreator: () => {} }, channel: { id: 'v1' }, notifyChannel: { id: 'notify' } });
    conn.emit('disconnected');
    await new Promise((r) => setTimeout(r, 10));

    assert.strictEqual(vm.isActive('g1'), false);
    assert.strictEqual(voiceLib.joinCalls.length, 1, 'no auto-reconnect');
    assert.strictEqual(sent.length, 1);
    assert.ok(/Disconnected/i.test(embedText(sent[0])));
  });

  await test('VoiceManager: Ready failure -> destroy + throws', async () => {
    const voiceLib = fakeVoiceLib();
    voiceLib.entersState = async () => { throw new Error('timeout'); };
    const vm = new VoiceManager({ client: { channels: { cache: new Map() } }, logger, voiceLib, stayMs: 1000 });
    await assert.rejects(() => vm.join({ guild: { id: 'g1', voiceAdapterCreator: () => {} }, channel: { id: 'v1' }, notifyChannel: null }), /Failed to connect/);
    assert.strictEqual(vm.isActive('g1'), false);
  });

  /* ───────────── slash router ───────────── */
  await test('slash: all commands registered with correct names', () => {
    const cmds = loadCommands();
    const names = [...cmds.keys()].sort();
    assert.deepStrictEqual(names, ['antilink', 'onvoice', 'rerole', 'setup', 'voicestatus']);
  });

  await test('slash: unknown command ignored', async () => {
    const handle = createSlashHandler({ commands: loadCommands(), logger });
    const res = await handle({ isChatInputCommand: () => true, commandName: 'tidakada', client: { context: {} } });
    assert.strictEqual(res, false);
  });

  await test('slash: command error replied with error embed', async () => {
    const commands = new Map([['boom', { data: { name: 'boom' }, execute: async () => { throw new Error('meledak'); } }]]);
    const handle = createSlashHandler({ commands, logger });
    const i = makeInteraction({});
    i.isChatInputCommand = () => true;
    i.commandName = 'boom';
    i.client = { context: {} };
    await handle(i);
    assert.ok(/Command failed/.test(embedText(i.captured.reply)));
  });

  fs.rmSync(tmpFile, { force: true });
  console.log(`\n${passed} feature checks passed.`);
})();
