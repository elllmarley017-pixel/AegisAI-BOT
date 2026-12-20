'use strict';

/**
 * Helper retry untuk operasi Discord yang kena rate limit (429).
 * Menghormati Retry-After dari Discord; backoff eksponensial bila tidak ada.
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Retry-After dalam milidetik (rawError.retry_after dalam detik). */
function retryAfterMs(err) {
  const raw = err?.rawError?.retry_after;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.ceil(raw * 1000);

  const direct = err?.retryAfter;
  if (typeof direct === 'number' && Number.isFinite(direct)) {
    return direct > 1000 ? Math.ceil(direct) : Math.ceil(direct * 1000);
  }
  return 0;
}

function isRateLimit(err) {
  return err?.status === 429
    || err?.httpStatus === 429
    || err?.code === 429
    || err?.name === 'RateLimitError';
}

/**
 * @param {() => Promise<any>} fn operasi Discord
 * @param {{ logger?: object, maxRetries?: number, baseDelayMs?: number, maxWaitMs?: number }} [opts]
 */
async function withDiscordRetry(fn, { logger = null, maxRetries = 4, baseDelayMs = 400, maxWaitMs = 20_000 } = {}) {
  let attempt = 0;

  for (;;) {
    try {
      return await fn();
    } catch (err) {
      attempt++;

      if (isRateLimit(err) && attempt <= maxRetries) {
        const hinted = retryAfterMs(err);
        const wait = Math.min(hinted > 0 ? hinted : baseDelayMs * 2 ** attempt, maxWaitMs);
        logger?.warn?.(`[retry] 429 — waiting ${wait}ms (attempt ${attempt}/${maxRetries})`);
        await sleep(wait + 200);
        continue;
      }

      throw err;
    }
  }
}

module.exports = { withDiscordRetry, retryAfterMs, isRateLimit, sleep };
