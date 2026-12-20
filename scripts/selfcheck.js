'use strict';

/**
 * Self-check offline: tidak menyentuh Discord maupun jaringan.
 * Jalankan: npm run selfcheck
 */

const assert = require('assert');
const { splitMessage } = require('../src/utils/messageSplitter');
const { sanitizeOutgoing } = require('../src/utils/sanitize');
const { ContextStore, HISTORY_LIMIT, CONTEXT_TTL_MS } = require('../src/services/contextStore');
const { RateLimiter, MAX_REQUESTS } = require('../src/utils/rateLimiter');
const { AIService, normalizeEndpoint } = require('../src/services/aiService');
const { readConfig } = require('../src/index');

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

(async () => {
  /* ── messageSplitter ── */
  await test('split: short text is not split', () => {
    assert.deepStrictEqual(splitMessage('halo dunia'), ['halo dunia']);
  });

  await test('split: empty string -> empty array', () => {
    assert.deepStrictEqual(splitMessage('   \n  '), []);
    assert.deepStrictEqual(splitMessage(null), []);
  });

  await test('split: long text splits to <= 2000 chars', () => {
    const text = Array.from({ length: 400 }, (_, i) => `baris nomor ${i} dengan sedikit isi tambahan`).join('\n');
    const chunks = splitMessage(text);
    assert.ok(chunks.length > 1, 'must be more than one chunk');
    for (const c of chunks) assert.ok(c.length <= 2000, `chunk ${c.length} > 2000`);
    assert.strictEqual(chunks.join('\n').replace(/\s+/g, ' '), text.replace(/\s+/g, ' '));
  });

  await test('split: code fences closed and reopened', () => {
    const body = Array.from({ length: 200 }, (_, i) => `const v${i} = ${i};`).join('\n');
    const text = '```js\n' + body + '\n```';
    const chunks = splitMessage(text);
    assert.ok(chunks.length > 1);
    for (const c of chunks) {
      const fences = (c.match(/```/g) || []).length;
      assert.strictEqual(fences % 2, 0, 'every chunk must have balanced fences');
      assert.ok(c.length <= 2000);
    }
    assert.ok(chunks[1].startsWith('```js'), 'follow-up chunk reopens with the same language');
  });

  /* ── sanitize ── */
  await test('sanitize: @everyone / @here neutralized', () => {
    const out = sanitizeOutgoing('hai @everyone dan @here <@123456789> <@&987654321>');
    assert.ok(!/@everyone/.test(out) && !/@here/.test(out));
    assert.ok(out.includes('@\u200beveryone'));
    assert.ok(out.includes('<@\u200b123456789>'));
  });

  /* ── contextStore ── */
  await test('context: isolated per user & channel', () => {
    const store = new ContextStore();
    store.append('u1', 'c1', [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]);
    store.append('u2', 'c1', [{ role: 'user', content: 'x' }, { role: 'assistant', content: 'y' }]);
    store.append('u1', 'c2', [{ role: 'user', content: 'p' }, { role: 'assistant', content: 'q' }]);
    assert.strictEqual(store.getHistory('u1', 'c1')[0].content, 'a');
    assert.strictEqual(store.getHistory('u2', 'c1')[0].content, 'x');
    assert.strictEqual(store.getHistory('u1', 'c2')[0].content, 'p');
    assert.deepStrictEqual(store.getHistory('u3', 'c1'), []);
  });

  await test('context: trimmed to history limit, starts with user', () => {
    const store = new ContextStore();
    for (let i = 0; i < HISTORY_LIMIT; i++) {
      store.append('u', 'c', [{ role: 'user', content: `u${i}` }, { role: 'assistant', content: `a${i}` }]);
    }
    const h = store.getHistory('u', 'c');
    assert.strictEqual(h.length, HISTORY_LIMIT);
    assert.strictEqual(h[0].role, 'user');
    assert.strictEqual(h[HISTORY_LIMIT - 1].content, `a${HISTORY_LIMIT - 1}`);
  });

  await test('context: reset clears stored context', () => {
    const store = new ContextStore();
    store.append('u', 'c', [{ role: 'user', content: 'hi' }]);
    assert.strictEqual(store.reset('u', 'c'), true);
    assert.deepStrictEqual(store.getHistory('u', 'c'), []);
    assert.strictEqual(store.reset('u', 'c'), false);
  });

  await test('context: expired entries (TTL) dropped', () => {
    const store = new ContextStore();
    store.append('u', 'c', [{ role: 'user', content: 'hi' }]);
    const entry = store.store.get(ContextStore.key('u', 'c'));
    entry.updatedAt = Date.now() - CONTEXT_TTL_MS - 1;
    assert.deepStrictEqual(store.getHistory('u', 'c'), []);
  });

  await test('context: sweep removes expired entries', () => {
    const store = new ContextStore();
    store.append('u', 'c', [{ role: 'user', content: 'hi' }]);
    store.store.get(ContextStore.key('u', 'c')).updatedAt = Date.now() - CONTEXT_TTL_MS - 1;
    assert.strictEqual(store.sweep(), 1);
    assert.strictEqual(store.store.size, 0);
  });

  /* ── rate limiter ── */
  await test('rate limit: blocks once quota is spent', () => {
    const rl = new RateLimiter();
    assert.strictEqual(rl.check('u').allowed, true);
    for (let i = 0; i < MAX_REQUESTS; i++) rl.consume('u');
    const res = rl.check('u');
    assert.strictEqual(res.allowed, false);
    assert.ok(res.retryAfterMs > 0);
    assert.strictEqual(rl.check('other').allowed, true);
  });

  /* ── aiService ── */
  await test('endpoint: base URL normalization', () => {
    assert.strictEqual(normalizeEndpoint('https://api.cent-ai.dev/v1/chat/completions'), 'https://api.cent-ai.dev/v1/chat/completions');
    assert.strictEqual(normalizeEndpoint('https://api.cent-ai.dev/v1/'), 'https://api.cent-ai.dev/v1/chat/completions');
    assert.strictEqual(normalizeEndpoint('https://api.cent-ai.dev'), 'https://api.cent-ai.dev/v1/chat/completions');
  });

  await test('aiService: payload is only model + messages + stream', async () => {
    let captured = null;
    const svc = new AIService({
      apiKey: 'test_key_1234567890', baseUrl: 'https://example.test/v1/chat/completions', model: 'm',
      httpClient: {
        post: async (url, body, cfg) => {
          captured = { url, body, cfg };
          return { status: 200, data: { choices: [{ message: { content: 'ok' } }] } };
        },
      },
    });
    await svc.chat([{ role: 'user', content: 'hai' }]);
    assert.deepStrictEqual(Object.keys(captured.body).sort(), ['messages', 'model', 'stream']);
    assert.strictEqual(captured.body.stream, false);
    assert.strictEqual(captured.body.temperature, undefined);
    assert.strictEqual(captured.body.max_tokens, undefined);
    assert.strictEqual(captured.cfg.timeout, undefined);
    assert.strictEqual(captured.cfg.headers.Authorization, 'Bearer test_key_1234567890');
  });

  await test('aiService: parses choices[0].message.content', async () => {
    const svc = new AIService({
      apiKey: 'test_key_1234567890', baseUrl: 'https://example.test/v1/chat/completions', model: 'm',
      httpClient: { post: async () => ({ status: 200, data: { choices: [{ message: { content: '  Halo!  ' }, finish_reason: 'stop' }], model: 'm', usage: {} } }) },
    });
    const out = await svc.chat([{ role: 'user', content: 'hai' }]);
    assert.strictEqual(out.content, 'Halo!');
  });

  await test('aiService: 401 maps to AUTH_FAILED without leaking the key', async () => {
    const svc = new AIService({
      apiKey: 'super_secret_key_abcdef', baseUrl: 'https://example.test/v1/chat/completions', model: 'm',
      httpClient: { post: async () => ({ status: 401, data: { error: { message: 'invalid key super_secret_key_abcdef' } }, headers: {} }) },
    });
    await assert.rejects(() => svc.chat([{ role: 'user', content: 'hai' }]), (err) => {
      assert.strictEqual(err.code, 'AUTH_FAILED');
      assert.ok(!err.message.includes('super_secret_key_abcdef'), 'key leaked into message');
      return true;
    });
  });

  await test('aiService: 429 maps to RATE_LIMITED with retry hint', async () => {
    const svc = new AIService({
      apiKey: 'k'.repeat(20), baseUrl: 'https://example.test/v1/chat/completions', model: 'm',
      httpClient: { post: async () => ({ status: 429, data: {}, headers: { 'retry-after': '7' } }) },
    });
    await assert.rejects(() => svc.chat([{ role: 'user', content: 'hai' }]), (err) => {
      assert.strictEqual(err.code, 'RATE_LIMITED');
      assert.ok(/7s/.test(err.message), err.message);
      return true;
    });
  });

  await test('aiService: 503 maps to SERVER_ERROR', async () => {
    const svc = new AIService({
      apiKey: 'k'.repeat(20), baseUrl: 'https://example.test/v1/chat/completions', model: 'm',
      httpClient: { post: async () => ({ status: 503, data: {}, headers: {} }) },
    });
    await assert.rejects(() => svc.chat([{ role: 'user', content: 'hai' }]), { code: 'SERVER_ERROR' });
  });

  await test('aiService: empty response -> EMPTY_RESPONSE', async () => {
    const svc = new AIService({
      apiKey: 'k'.repeat(20), baseUrl: 'https://example.test/v1/chat/completions', model: 'm',
      httpClient: { post: async () => ({ status: 200, data: { choices: [{ message: { content: '   ' } }] } }) },
    });
    await assert.rejects(() => svc.chat([{ role: 'user', content: 'hai' }]), { code: 'EMPTY_RESPONSE' });
  });

  await test('aiService: timeout maps to TIMEOUT', async () => {
    const svc = new AIService({
      apiKey: 'k'.repeat(20), baseUrl: 'https://example.test/v1/chat/completions', model: 'm',
      httpClient: { post: async () => { const e = new Error('socket timeout'); e.code = 'ECONNABORTED'; throw e; } },
    });
    await assert.rejects(() => svc.chat([{ role: 'user', content: 'hai' }]), { code: 'TIMEOUT' });
  });

  await test('aiService: broken JSON rejected', async () => {
    const svc = new AIService({
      apiKey: 'k'.repeat(20), baseUrl: 'https://example.test/v1/chat/completions', model: 'm',
      httpClient: { post: async () => ({ status: 200, data: '<html>502</html>' }) },
    });
    await assert.rejects(() => svc.chat([{ role: 'user', content: 'hai' }]), { code: 'INVALID_RESPONSE' });
  });

  await test('aiService: empty prompt rejected before request', async () => {
    const svc = new AIService({
      apiKey: 'k'.repeat(20), baseUrl: 'https://example.test/v1/chat/completions', model: 'm',
      httpClient: { post: async () => { throw new Error('must not be called'); } },
    });
    await assert.rejects(() => svc.chat([]), { code: 'EMPTY_PROMPT' });
  });

  /* ── config ── */
  await test('config: Snowflake ID as token rejected with clear message', () => {
    assert.throws(() => readConfig({ DISCORD_TOKEN: '1518673219769602108', AI_API_KEY: 'x', AI_BASE_URL: 'https://a.dev/v1', AI_MODEL: 'm' }), /Snowflake/);
  });

  await test('config: reads only 5 keys, ignores the rest', () => {
    const cfg = readConfig({
      DISCORD_TOKEN: 'aaa.bbb.ccc', AI_API_KEY: 'cai_x', AI_BASE_URL: 'https://api.cent-ai.dev/v1/chat/completions',
      AI_MODEL: 'deepseek-v4.1-flash-uncensored', SERVER_ID: '1483208326954356906',
      AI_TEMPERATURE: '0.9', MAX_CONTEXT_MESSAGES: '99', SYSTEM_PROMPT: 'apa pun',
    });
    assert.deepStrictEqual(Object.keys(cfg).sort(), ['aiApiKey', 'aiBaseUrl', 'aiModel', 'discordToken', 'serverId']);
    assert.strictEqual(cfg.serverId, '1483208326954356906');
  });

  console.log(`\n${passed} checks passed.`);
})();
