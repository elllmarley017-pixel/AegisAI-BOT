'use strict';

/**
 * Flow check: simulasi alur mentionHandler tanpa koneksi Discord / jaringan.
 * Jalankan: npm run flowcheck
 */
const createMentionHandler = require('../src/handlers/mentionHandler');
const { ContextStore } = require('../src/services/contextStore');
const { RateLimiter, MAX_REQUESTS } = require('../src/utils/rateLimiter');
const { AIServiceError } = require('../src/services/aiService');

const BOT_ID = '111111111111111111';
const USER_ID = '222222222222222222';
const CHANNEL_ID = '444444444444444444';
let sent = [];

const client = { user: { id: BOT_ID } };

function makeChannel() {
  return {
    isSendable: () => true,
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }),
    sendTyping: async () => {},
    send: async (o) => { sent.push({ kind: 'channel', content: o.content }); return { id: 'x' }; },
  };
}

function makeMessage({ authorId = USER_ID, bot = false, content, channel = makeChannel() }) {
  const holder = {
    channel, channelId: CHANNEL_ID, guildId: '333', system: false, content,
    author: { id: authorId, bot, tag: `user#${authorId.slice(-4)}` },
  };
  holder.reply = async (o) => {
    sent.push({ kind: 'reply', content: o.content });
    const msg = { id: 'ph', content: o.content, edit: async (e) => { sent.push({ kind: 'edit', content: e.content }); return msg; } };
    return msg;
  };
  return holder;
}

const longAnswer = 'A'.repeat(1500) + '\n\n```js\n'
  + Array.from({ length: 80 }, (_, i) => `const a${i} = ${i};`).join('\n') + '\n```';

const logger = { info() {}, warn() {}, error() {}, debug() {} };

(async () => {
  const contextStore = new ContextStore();
  const rateLimiter = new RateLimiter();
  const prompts = [];
  let calls = 0;
  const aiService = {
    chat: async (msgs) => {
      calls++;
      prompts.push(msgs);
      return { content: calls === 1 ? longAnswer : 'jawaban kedua', model: 'm', usage: null };
    },
  };
  const handle = createMentionHandler({ client, aiService, contextStore, rateLimiter, logger });
  const r = {};

  await handle(makeMessage({ content: 'halo tanpa mention' }));
  r.abaikanTanpaMention = calls === 0 && sent.length === 0;

  await handle(makeMessage({ bot: true, content: `<@${BOT_ID}> halo` }));
  r.abaikanBot = calls === 0 && sent.length === 0;

  await handle(makeMessage({ content: `<@${BOT_ID}>    ` }));
  r.abaikanMentionKosong = calls === 0 && sent.length === 0;

  await handle(makeMessage({ content: `<@!${BOT_ID}> Halo, siapa kamu?` }));
  r.panggilAI = calls === 1;
  r.mentionDibuang = prompts[0].some((m) => m.role === 'user' && m.content === 'Halo, siapa kamu?');
  r.tanpaSystemPrompt = prompts[0].every((m) => m.role !== 'system');
  r.placeholderThinking = sent[0]?.content === 'Thinking...';
  const rest = sent.filter((s) => s.kind === 'channel');
  r.pesanDipecah = rest.length >= 1 && rest.every((s) => s.content.length <= 2000);
  r.fenceSeimbang = rest.every((s) => (s.content.match(/```/g) || []).length % 2 === 0);
  r.pesanPertamaDikirimViaEdit = sent.some((s) => s.kind === 'edit');

  await handle(makeMessage({ content: `<@${BOT_ID}> Jelaskan JavaScript.` }));
  r.konteksTerbawa = prompts[1].length === 3 && prompts[1][0].role === 'user' && prompts[1][1].role === 'assistant';

  sent = [];
  await handle(makeMessage({ content: `<@${BOT_ID}> reset` }));
  r.resetKonteks = /reset/i.test(sent[0]?.content || '');
  r.konteksKosongSetelahReset = contextStore.getHistory(USER_ID, CHANNEL_ID).length === 0;

  // rate limit: habiskan kuota
  sent = [];
  rateLimiter.reset();
  for (let i = 0; i < MAX_REQUESTS; i++) await handle(makeMessage({ content: `<@${BOT_ID}> pesan ${i}` }));
  await handle(makeMessage({ content: `<@${BOT_ID}> kelebihan` }));
  r.rateLimitDibalas = sent.some((s) => /Slow down/.test(s.content || ''));

  // error path
  sent = [];
  const handleErr = createMentionHandler({
    client,
    aiService: { chat: async () => { throw new AIServiceError('AI API key rejected (HTTP 401). Check AI_API_KEY.', { code: 'AUTH_FAILED', status: 401 }); } },
    contextStore: new ContextStore(),
    rateLimiter: new RateLimiter(),
    logger,
  });
  await handleErr(makeMessage({ content: `<@${BOT_ID}> test error` }));
  r.errorDilaporkan = sent.some((s) => /API key rejected/.test(s.content || ''));

  // izin kurang
  sent = [];
  const handlePerm = createMentionHandler({
    client,
    aiService: { chat: async () => ({ content: 'x' }) },
    contextStore: new ContextStore(),
    rateLimiter: new RateLimiter(),
    logger,
  });
  const msg = makeMessage({ content: `<@${BOT_ID}> halo` });
  msg.channel = { ...makeChannel(), permissionsFor: () => ({ has: () => false }) };
  await handlePerm(msg);
  r.izinKurangDiabaikan = sent.length === 0;

  // input kepanjangan
  sent = [];
  const handleLong = createMentionHandler({
    client,
    aiService: { chat: async () => ({ content: 'x' }) },
    contextStore: new ContextStore(),
    rateLimiter: new RateLimiter(),
    logger,
  });
  await handleLong(makeMessage({ content: `<@${BOT_ID}> ` + 'x'.repeat(2500) }));
  r.inputKepanjanganDitolak = sent.some((s) => /too long/i.test(s.content || ''));

  const failed = Object.entries(r).filter(([, v]) => !v).map(([k]) => k);
  for (const [k, v] of Object.entries(r)) console.log(`  ${v ? 'ok  ' : 'FAIL'} ${k}`);
  console.log(failed.length === 0 ? '\nall flow scenarios passed' : `\nfailed: ${failed.join(', ')}`);
  process.exit(failed.length === 0 ? 0 : 1);
})();
