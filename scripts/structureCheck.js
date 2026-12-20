'use strict';

/**
 * Structure check: /rerole dan /setup (mock penuh, tanpa Discord/AI jaringan).
 * Jalankan: npm run structurecheck
 */

const assert = require('assert');
const { ChannelType, PermissionFlagsBits } = require('discord.js');

const { extractJson, askJson } = require('../src/utils/aiJson');
const {
  sanitizeRoleName, sanitizeChannelName, normalizeKey, uniqueName, generateRoleNames,
  composeChannelName, extractEmoji, CHANNEL_EMOJI_SEPARATOR,
} = require('../src/services/aiNameGenerator');
const rerole = require('../src/commands/rerole');
const setup = require('../src/commands/setup');
const { withDiscordRetry } = require('../src/utils/retry');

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

/* ───────────── mocks ───────────── */

function perms(list) {
  return { has: (flag) => list.includes(flag) };
}

function makeRole({ id, name, position = 1, managed = false, setNameImpl = null }) {
  const role = {
    id, name, position, managed,
    renames: [],
    setName: async (n) => {
      if (setNameImpl) await setNameImpl(n);
      role.renames.push(n);
      role.name = n;
      return role;
    },
  };
  return role;
}

function makeChannel({ id, name, type = ChannelType.GuildText, parent = null, setNameImpl = null }) {
  const ch = {
    id, name, type, parent,
    renames: [],
    setName: async (n) => {
      if (setNameImpl) await setNameImpl(n);
      ch.renames.push(n);
      ch.name = n;
      return ch;
    },
  };
  return ch;
}

function makeGuild({ roles = [], channels = [], botTopPosition = 10, mePerms = null, memberCount = 25 } = {}) {
  const createdChannels = [];
  const guild = {
    id: 'g1',
    memberCount,
    created: createdChannels,
    roles: { cache: new Map(roles.map((r) => [r.id, r])) },
    channels: {
      cache: new Map(channels.map((c) => [c.id, c])),
      create: async (payload) => {
        createdChannels.push(payload);
        const ch = makeChannel({ id: `new-${createdChannels.length}`, name: payload.name, type: payload.type, parent: payload.parent ? { id: payload.parent, name: 'parent' } : null });
        guild.channels.cache.set(ch.id, ch);
        return ch;
      },
    },
    members: {
      me: {
        permissions: perms(mePerms || [PermissionFlagsBits.ManageRoles, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.Connect]),
        roles: { highest: { position: botTopPosition } },
      },
    },
  };
  return guild;
}

function makeInteraction({ guild, permList = [], role = null, all = false, option = 'new', type = 'gamer', emoji = 'on' }) {
  const captured = { reply: null, editReplys: [], deferred: false };
  const interaction = {
    captured,
    guild,
    guildId: guild?.id,
    user: { tag: 'admin#0001' },
    memberPermissions: perms(permList),
    replied: false,
    deferred: false,
    options: {
      getRole: () => role,
      getBoolean: (n) => (n === 'all' ? all : null),
      getString: (n) => (n === 'type' ? type : n === 'emoji' ? emoji : n === 'option' ? option : null),
      getChannel: () => null,
    },
    reply: async (p) => { captured.reply = p; interaction.replied = true; },
    deferReply: async () => { captured.deferred = true; interaction.deferred = true; },
    editReply: async (p) => { captured.editReplys.push(p); },
    followUp: async () => {},
  };
  return interaction;
}

function aiStub(payload) {
  const calls = [];
  return {
    calls,
    chat: async (messages) => {
      calls.push(messages);
      const content = typeof payload === 'function' ? payload(messages) : payload;
      return { content, model: 'stub', usage: null };
    },
  };
}

function embedText(payload) {
  const e = payload?.embeds?.[0];
  if (!e) return '';
  return JSON.stringify(typeof e.toJSON === 'function' ? e.toJSON() : e);
}

function lastEmbed(interaction) {
  return interaction.captured.editReplys[interaction.captured.editReplys.length - 1];
}

(async () => {
  /* ───────────── aiJson ───────────── */
  await test('aiJson: plain, fenced, and prose-wrapped JSON', () => {
    assert.deepStrictEqual(extractJson('{"a":1}'), { a: 1 });
    assert.deepStrictEqual(extractJson('```json\n{"a":2}\n```'), { a: 2 });
    assert.deepStrictEqual(extractJson('Tentu! Berikut hasilnya:\n{"a":3}\nSemoga membantu.'), { a: 3 });
    assert.strictEqual(extractJson('bukan json sama sekali'), null);
  });

  await test('aiJson: askJson throws AI_INVALID_JSON on bad reply', async () => {
    const svc = aiStub('maaf saya tidak bisa');
    await assert.rejects(() => askJson(svc, { system: 's', user: 'u' }), (e) => e.code === 'AI_INVALID_JSON');
  });

  /* ───────────── sanitasi nama ───────────── */
  await test('role name: newlines stripped, everyone/here rejected, leading @ removed', () => {
    assert.strictEqual(sanitizeRoleName('  @Elite\nWarrior  '), 'Elite Warrior');
    assert.strictEqual(sanitizeRoleName('everyone'), null);
    assert.strictEqual(sanitizeRoleName('Here'), null);
    assert.strictEqual(sanitizeRoleName('   '), null);
    assert.strictEqual(sanitizeRoleName('x'.repeat(150)).length, 100);
  });

  await test('text channel name: lowercase, spaces -> dash, emoji kept', () => {
    assert.strictEqual(sanitizeChannelName('🎮 Game Night', 'text'), '🎮-game-night');
    assert.strictEqual(sanitizeChannelName('Info  Server!!', 'text'), 'info-server');
    assert.strictEqual(sanitizeChannelName('Voice Lobby', 'voice'), 'Voice Lobby');
    assert.strictEqual(sanitizeChannelName('   ', 'text'), null);
  });

  await test('channel format: <emoji>┃<name> when on, plain when off, <= 100 chars', () => {
    assert.strictEqual(composeChannelName('announcements', '📢'), `📢${CHANNEL_EMOJI_SEPARATOR}announcements`);
    assert.strictEqual(composeChannelName('announcements', ''), 'announcements');
    assert.strictEqual(extractEmoji('🎮┃game-night'), '🎮');
    assert.strictEqual(extractEmoji('tanpa emoji'), '');
    const long = composeChannelName('a'.repeat(120), '📢');
    assert.strictEqual(long.length, 100);
    assert.ok(long.startsWith('📢┃'));
    // emoji dimatikan → emoji & pemisah ikut dibuang
    assert.strictEqual(sanitizeChannelName('📢┃Info Server', 'text', { allowEmoji: false }), 'info-server');
  });

  await test('normalizeKey & uniqueName: duplicate detection + numeric suffix', () => {
    assert.strictEqual(normalizeKey('🎮 Game-Night!'), normalizeKey('game night'));
    const taken = new Set(['elite warrior']);
    assert.strictEqual(uniqueName('Elite Warrior', taken, false), 'Elite Warrior 2');
    assert.strictEqual(uniqueName('Rules', taken, false), 'Rules');
  });

  await test('generateRoleNames: only valid ids and clean names returned', async () => {
    const svc = aiStub('```json\n{"roles":[{"id":"r1","name":"⚔️ Elit"},{"id":"r2","name":"everyone"},{"id":"r3","name":""}]}\n```');
    const map = await generateRoleNames(svc, { roles: [{ id: 'r1', name: 'A' }, { id: 'r2', name: 'B' }], theme: 'gamer', emoji: true });
    assert.strictEqual(map.size, 1);
    assert.strictEqual(map.get('r1'), '⚔️ Elit');
    assert.ok(/gamer/i.test(svc.calls[0][1].content));
  });

  /* ───────────── retry 429 ───────────── */
  await test('retry: 429 with Retry-After retried then succeeds', async () => {
    let n = 0;
    const out = await withDiscordRetry(async () => {
      n++;
      if (n === 1) throw Object.assign(new Error('rate'), { status: 429, rawError: { retry_after: 0.01 } });
      return 'ok';
    }, { logger, maxRetries: 2, baseDelayMs: 5 });
    assert.strictEqual(out, 'ok');
    assert.strictEqual(n, 2);
  });

  /* ───────────── /rerole ───────────── */
  await test('/rerole: denied without permission', async () => {
    const guild = makeGuild({ roles: [makeRole({ id: 'r1', name: 'Member', position: 1 })] });
    const i = makeInteraction({ guild, permList: [] });
    await rerole.execute(i, { logger, aiService: aiStub('{}'), client: {} });
    assert.ok(/Access denied/.test(embedText(i.captured.reply)));
  });

  await test('/rerole: no role and all:false -> no target error', async () => {
    const guild = makeGuild({ roles: [makeRole({ id: 'r1', name: 'Member', position: 1 })] });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageRoles] });
    await rerole.execute(i, { logger, aiService: aiStub('{}'), client: {} });
    assert.ok(/No target/.test(embedText(i.captured.reply)));
  });

  await test('/rerole all: only editable roles sent to AI', async () => {
    const everyone = makeRole({ id: 'g1', name: '@everyone', position: 0 });
    const member = makeRole({ id: 'r1', name: 'Member', position: 1 });
    const botRole = makeRole({ id: 'r2', name: 'AegisAI', position: 9, managed: true });
    const above = makeRole({ id: 'r3', name: 'Owner', position: 12 });
    const guild = makeGuild({ roles: [everyone, member, botRole, above], botTopPosition: 10 });

    const svc = aiStub('{"roles":[{"id":"r1","name":"⚔️ Petarung"}]}');
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageRoles], all: true, type: 'gamer', emoji: 'on' });

    await rerole.execute(i, { logger, aiService: svc, client: {} });

    const sent = svc.calls[0][1].content;
    assert.ok(sent.includes('r1'), 'editable role must be sent');
    assert.ok(!sent.includes('r2'), 'managed role must not be sent');
    assert.ok(!sent.includes('r3'), 'role above bot must not be sent');
    assert.ok(!/\bg1\b/.test(sent), '@everyone must not be sent');

    assert.deepStrictEqual(member.renames, ['⚔️ Petarung']);
    assert.deepStrictEqual(everyone.renames, []);
    assert.deepStrictEqual(botRole.renames, []);
    assert.ok(/Renamed/.test(embedText(lastEmbed(i))));
  });

  await test('/rerole specific role: hierarchy respected', async () => {
    const above = makeRole({ id: 'r3', name: 'Owner', position: 12 });
    const guild = makeGuild({ roles: [above], botTopPosition: 10 });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.Administrator], role: above });

    await rerole.execute(i, { logger, aiService: aiStub('{}'), client: {} });
    assert.ok(/Role not editable/.test(embedText(i.captured.reply)));
    assert.ok(/above the bot/.test(embedText(i.captured.reply)));
  });

  await test('/rerole: name clash gets suffix, 429 retried', async () => {
    let first = true;
    const target = makeRole({
      id: 'r1', name: 'Member', position: 1,
      setNameImpl: async () => {
        if (first) { first = false; throw Object.assign(new Error('rate'), { status: 429, rawError: { retry_after: 0.01 } }); }
      },
    });
    const other = makeRole({ id: 'r2', name: '⚔️ Elit', position: 2 });
    const guild = makeGuild({ roles: [target, other], botTopPosition: 10 });

    const svc = aiStub('{"roles":[{"id":"r1","name":"⚔️ Elit"}]}');
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageRoles], role: target });

    await rerole.execute(i, { logger, aiService: svc, client: {} });
    assert.deepStrictEqual(target.renames, ['⚔️ Elit 2']);
  });

  await test('/rerole: non-JSON AI reply -> error embed, no crash', async () => {
    const target = makeRole({ id: 'r1', name: 'Member', position: 1 });
    const guild = makeGuild({ roles: [target], botTopPosition: 10 });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageRoles], role: target });

    await rerole.execute(i, { logger, aiService: aiStub('maaf, tidak bisa'), client: {} });
    assert.ok(/Name generation failed/.test(embedText(lastEmbed(i))));
    assert.deepStrictEqual(target.renames, []);
  });

  await test('/rerole: same name as before -> skipped', async () => {
    const target = makeRole({ id: 'r1', name: '⚔️ Petarung', position: 1 });
    const guild = makeGuild({ roles: [target], botTopPosition: 10 });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageRoles], role: target });

    await rerole.execute(i, { logger, aiService: aiStub('{"roles":[{"id":"r1","name":"⚔️ Petarung"}]}'), client: {} });
    assert.deepStrictEqual(target.renames, []);
    assert.ok(/Skipped/.test(embedText(lastEmbed(i))));
  });

  /* ───────────── /setup new ───────────── */
  await test('/setup new: duplicates skipped, rest created', async () => {
    const existing = [
      makeChannel({ id: 'c1', name: 'general' }),
      makeChannel({ id: 'c2', name: 'rules-info', type: ChannelType.GuildText }),
    ];
    const guild = makeGuild({ channels: existing });

    const aiPayload = JSON.stringify({
      channels: [
        { name: 'general', emoji: '💬', type: 'text', category: null, topic: 'duplikat persis' },
        { name: 'rules', emoji: '📜', type: 'text', category: null, topic: 'duplikat fungsi' },
        { name: 'game-night', emoji: '🎮', type: 'text', category: 'ARCADE', topic: 'Main bareng' },
        { name: 'ARCADE', emoji: '🕹️', type: 'category', category: null, topic: null },
      ],
    });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageChannels], option: 'new' });

    await setup.execute(i, { logger, aiService: aiStub(aiPayload), client: {} });

    const names = guild.created.map((c) => c.name);
    assert.ok(names.includes(`🎮${CHANNEL_EMOJI_SEPARATOR}game-night`), `dibuat: ${names}`);
    assert.ok(names.includes(`🕹️${CHANNEL_EMOJI_SEPARATOR}ARCADE`), `categories: ${names}`);
    assert.ok(!names.includes('general'), 'exact duplicate must not be created');
    assert.ok(!names.some((n) => n.includes('rules')), 'functional duplicate must not be created');
    for (const n of names) assert.ok(n.length <= 100 && /┃/.test(n), `format salah: ${n}`);

    const gameNight = guild.created.find((c) => c.name === `🎮${CHANNEL_EMOJI_SEPARATOR}game-night`);
    assert.strictEqual(gameNight.type, ChannelType.GuildText);
    assert.strictEqual(gameNight.topic, 'Main bareng');
    assert.ok(gameNight.parent, 'channel must nest under ARCADE');
  });

  await test('/setup new: category created first, channels nested inside', async () => {
    const guild = makeGuild({ channels: [] });
    const aiPayload = JSON.stringify({
      channels: [
        { name: 'multimedia', emoji: '📺', type: 'text', category: 'LOUNGE', topic: 'video & audio' },
        { name: 'LOUNGE', emoji: '🎪', type: 'category', category: null, topic: null },
        { name: 'Voice Chill', emoji: '🎙️', type: 'voice', category: 'LOUNGE', topic: null },
      ],
    });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageChannels], option: 'new' });

    await setup.execute(i, { logger, aiService: aiStub(aiPayload), client: {} });

    assert.strictEqual(guild.created[0].type, ChannelType.GuildCategory, 'category must be created first');
    assert.strictEqual(guild.created[0].name, `🎪${CHANNEL_EMOJI_SEPARATOR}LOUNGE`);
    const voice = guild.created.find((c) => c.name === `🎙️${CHANNEL_EMOJI_SEPARATOR}Voice Chill`);
    assert.strictEqual(voice.type, ChannelType.GuildVoice);
    assert.ok(voice.parent, 'voice channel nests under the category');
    assert.strictEqual(voice.topic, undefined, 'voice channel must not have a topic');
  });

  await test('/setup new: no AI channels -> info embed, nothing created', async () => {
    const guild = makeGuild({ channels: [makeChannel({ id: 'c1', name: 'general' })] });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageChannels], option: 'new' });
    await setup.execute(i, { logger, aiService: aiStub('{"channels":[]}'), client: {} });
    assert.strictEqual(guild.created.length, 0);
    assert.ok(/No new channels/.test(embedText(lastEmbed(i))));
  });

  await test('/setup new emoji:off -> no emoji, no ┃ separator', async () => {
    const guild = makeGuild({ channels: [] });
    const aiPayload = JSON.stringify({
      channels: [
        { name: '📢 announcements', emoji: '📢', type: 'announcement', category: null, topic: 'info' },
        { name: 'game-night', emoji: '🎮', type: 'text', category: null, topic: null },
      ],
    });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageChannels], option: 'new', emoji: 'off' });

    await setup.execute(i, { logger, aiService: aiStub(aiPayload), client: {} });

    const names = guild.created.map((c) => c.name);
    assert.deepStrictEqual(names, ['announcements', 'game-night']);
    for (const n of names) assert.ok(!/┃/.test(n) && !/\p{Extended_Pictographic}/u.test(n), `still has emoji: ${n}`);
  });

  await test('/setup new emoji:on without AI emoji -> type fallback', async () => {
    const guild = makeGuild({ channels: [] });
    const aiPayload = JSON.stringify({
      channels: [
        { name: 'general-chat', emoji: null, type: 'text', category: null, topic: null },
        { name: 'Voice Hub', emoji: null, type: 'voice', category: null, topic: null },
      ],
    });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageChannels], option: 'new', emoji: 'on' });

    await setup.execute(i, { logger, aiService: aiStub(aiPayload), client: {} });

    const names = guild.created.map((c) => c.name);
    assert.deepStrictEqual(names, [`💬${CHANNEL_EMOJI_SEPARATOR}general-chat`, `🔊${CHANNEL_EMOJI_SEPARATOR}Voice Hub`]);
  });

  await test('/setup all emoji:off -> emoji stripped, no separator', async () => {
    const text = makeChannel({ id: 'c1', name: 'general', type: ChannelType.GuildText });
    const guild = makeGuild({ channels: [text] });
    const aiPayload = JSON.stringify({ channels: [{ id: 'c1', name: '📜 arsip utama', emoji: '📜' }] });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageChannels], option: 'all', emoji: 'off' });

    await setup.execute(i, { logger, aiService: aiStub(aiPayload), client: {} });

    assert.deepStrictEqual(text.renames, ['arsip-utama']);
  });

  /* ───────────── /setup all ───────────── */
  await test('/setup all: renames channels only, categories untouched', async () => {
    const cat = makeChannel({ id: 'cat1', name: 'Umum', type: ChannelType.GuildCategory });
    const text = makeChannel({ id: 'c1', name: 'general', type: ChannelType.GuildText });
    const voice = makeChannel({ id: 'c2', name: 'Voice Room', type: ChannelType.GuildVoice });
    const guild = makeGuild({ channels: [cat, text, voice] });

    const aiPayload = JSON.stringify({
      channels: [
        { id: 'c1', name: 'cosmos-chat', emoji: '🌌' },
        { id: 'c2', name: 'Void Chamber', emoji: '🎧' },
        { id: 'cat1', name: 'harusnya-diabaikan', emoji: '📁' },
      ],
    });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageChannels], option: 'all' });

    await setup.execute(i, { logger, aiService: aiStub(aiPayload), client: {} });

    assert.deepStrictEqual(text.renames, [`🌌${CHANNEL_EMOJI_SEPARATOR}cosmos-chat`]);
    assert.deepStrictEqual(voice.renames, [`🎧${CHANNEL_EMOJI_SEPARATOR}Void Chamber`]);
    assert.deepStrictEqual(cat.renames, [], 'category must not be renamed');
    assert.strictEqual(guild.created.length, 0, 'must not create new channels');
  });

  await test('/setup all: only non-category channels sent to AI', async () => {
    const cat = makeChannel({ id: 'cat1', name: 'Umum', type: ChannelType.GuildCategory });
    const text = makeChannel({ id: 'c1', name: 'general', type: ChannelType.GuildText });
    const guild = makeGuild({ channels: [cat, text] });
    const svc = aiStub('{"channels":[{"id":"c1","name":"📜 arsip"}]}');
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.ManageChannels], option: 'all' });

    await setup.execute(i, { logger, aiService: svc, client: {} });
    const prompt = svc.calls[0][1].content;
    assert.ok(prompt.includes('c1'));
    assert.ok(!prompt.includes('cat1'));
  });

  await test('/setup all: denied before deferring', async () => {
    const guild = makeGuild({ channels: [makeChannel({ id: 'c1', name: 'general' })] });
    const i = makeInteraction({ guild, permList: [], option: 'all' });
    await setup.execute(i, { logger, aiService: aiStub('{}'), client: {} });
    assert.ok(/Access denied/.test(embedText(i.captured.reply)));
    assert.strictEqual(i.captured.deferred, false);
  });

  await test('/setup: bot without Manage Channels -> rejected', async () => {
    const guild = makeGuild({
      channels: [makeChannel({ id: 'c1', name: 'general' })],
      mePerms: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages],
    });
    const i = makeInteraction({ guild, permList: [PermissionFlagsBits.Administrator], option: 'all' });
    await setup.execute(i, { logger, aiService: aiStub('{}'), client: {} });
    assert.ok(/Missing permission/.test(embedText(i.captured.reply)));
  });

  console.log(`\n${passed} structure checks passed.`);
})();
