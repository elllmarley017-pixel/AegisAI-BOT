'use strict';

/**
 * Klien Cent-AI (OpenAI-compatible Chat Completions).
 * Satu request per panggilan: tidak ada knob tuning, tidak ada retry.
 * Seluruh kegagalan dipetakan ke pesan aman — API key tidak pernah ikut
 * ke dalam Error.message, log, maupun pesan Discord.
 */

const axios = require('axios');

class AIServiceError extends Error {
  constructor(message, { code = 'AI_ERROR', status = null, retryAfterMs = 0, detail = null } = {}) {
    super(message);
    this.name = 'AIServiceError';
    this.code = code;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.detail = detail; // log internal saja
  }
}

/** Terima base URL penuh maupun root API. */
function normalizeEndpoint(baseUrl) {
  const trimmed = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/\/chat\/completions$/.test(trimmed)) return trimmed;
  if (/\/v1$/.test(trimmed)) return `${trimmed}/chat/completions`;
  return `${trimmed}/v1/chat/completions`;
}

function clampDetail(value, max = 300) {
  if (value === null || value === undefined) return null;
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  if (!str) return null;
  return str.length > max ? `${str.slice(0, max)}…` : str;
}

class AIService {
  constructor({ apiKey, baseUrl, model, httpClient = null, logger = null }) {
    if (!apiKey) throw new Error('AIService: apiKey is required');
    if (!baseUrl) throw new Error('AIService: baseUrl is required');
    if (!model) throw new Error('AIService: model is required');

    this.apiKey = apiKey;
    this.endpoint = normalizeEndpoint(baseUrl);
    this.model = model;
    this.logger = logger;
    this.http = httpClient || axios;
  }

  _headers() {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
    };
  }

  /**
   * @param {Array<{role: string, content: string}>} messages
   * @returns {Promise<{content: string, model: string, usage: object|null, finishReason: string|null}>}
   */
  async chat(messages) {
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new AIServiceError('No messages to send to AI.', { code: 'EMPTY_PROMPT' });
    }

    const payload = {
      model: this.model,
      messages,
      stream: false,
    };

    let res;
    try {
      res = await this.http.post(this.endpoint, payload, {
        headers: this._headers(),
        // semua status dianggap sukses transport agar dipetakan sendiri
        validateStatus: () => true,
        maxRedirects: 0,
      });
    } catch (err) {
      throw this._mapNetworkError(err);
    }

    if (res.status >= 200 && res.status < 300) {
      return this._parse(res.data);
    }
    throw this._mapHttpError(res.status, res.data, res.headers);
  }

  _parse(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new AIServiceError('Invalid AI response (not a JSON object).', { code: 'INVALID_RESPONSE' });
    }

    const choice = Array.isArray(data.choices) ? data.choices[0] : null;
    if (!choice || !choice.message) {
      throw new AIServiceError('Unrecognized AI response (empty choices).', { code: 'INVALID_RESPONSE' });
    }

    let content = choice.message.content;
    if (Array.isArray(content)) {
      content = content
        .map((part) => (typeof part === 'string' ? part : part?.text || ''))
        .join('');
    }

    if (typeof content !== 'string' || !content.trim()) {
      throw new AIServiceError('AI returned an empty response.', { code: 'EMPTY_RESPONSE' });
    }

    return {
      content: content.trim(),
      model: data.model || this.model,
      usage: data.usage || null,
      finishReason: choice.finish_reason ?? null,
    };
  }

  _retryAfterFromHeaders(headers = {}) {
    const raw = headers['retry-after'] ?? headers['Retry-After'];
    if (raw === undefined) return 0;
    const seconds = Number(raw);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(raw);
    return Number.isNaN(date) ? 0 : Math.max(0, date - Date.now());
  }

  _mapHttpError(status, data, headers = {}) {
    const detail = clampDetail(data?.error?.message ?? data?.message ?? data);
    const retryAfterMs = this._retryAfterFromHeaders(headers);

    switch (status) {
      case 400:
        return new AIServiceError('AI API rejected the request (HTTP 400).', {
          code: 'BAD_REQUEST', status, detail,
        });
      case 401:
      case 403:
        return new AIServiceError(`AI API key rejected (HTTP ${status}). Check AI_API_KEY.`, {
          code: 'AUTH_FAILED', status, detail,
        });
      case 404:
        return new AIServiceError('AI endpoint or model not found (HTTP 404). Check AI_BASE_URL and AI_MODEL.', {
          code: 'NOT_FOUND', status, detail,
        });
      case 429: {
        const secs = Math.ceil((retryAfterMs || 5000) / 1000);
        return new AIServiceError(`AI rate limit hit (HTTP 429). Retry in ~${secs}s.`, {
          code: 'RATE_LIMITED', status, retryAfterMs, detail,
        });
      }
      default:
        if (status >= 500) {
          return new AIServiceError(`AI server unavailable (HTTP ${status}). Try again shortly.`, {
            code: 'SERVER_ERROR', status, retryAfterMs, detail,
          });
        }
        return new AIServiceError(`AI API returned an unexpected status (HTTP ${status}).`, {
          code: 'HTTP_ERROR', status, detail,
        });
    }
  }

  _mapNetworkError(err) {
    const code = err?.code || err?.cause?.code || '';

    if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout/i.test(err?.message || '')) {
      return new AIServiceError('AI request timed out. Try again shortly.', {
        code: 'TIMEOUT', detail: clampDetail(err?.message),
      });
    }
    if (['ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'EAI_AGAIN', 'EHOSTUNREACH', 'EPIPE'].includes(code)) {
      return new AIServiceError('Cannot reach the AI server. Check network / AI_BASE_URL.', {
        code: 'NETWORK', detail: clampDetail(err?.message),
      });
    }
    if (err instanceof SyntaxError) {
      return new AIServiceError('AI response is not valid JSON.', { code: 'INVALID_RESPONSE' });
    }
    return new AIServiceError('Unexpected error contacting the AI API.', {
      code: 'UNKNOWN', detail: clampDetail(err?.message),
    });
  }
}

module.exports = { AIService, AIServiceError, normalizeEndpoint };
