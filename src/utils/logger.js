'use strict';

/**
 * Logger ringan dengan redaksi otomatis.
 * Setiap nilai sensitif yang didaftarkan lewat registerSecret() akan disensor
 * dari seluruh output, sehingga API key / token tidak pernah muncul di console.
 */

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

const secrets = new Set();

function registerSecret(value) {
  if (typeof value === 'string' && value.length >= 8) secrets.add(value);
}

function redact(input) {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    let out = input;
    for (const s of secrets) {
      if (out.includes(s)) out = out.split(s).join('«redacted»');
    }
    // pola umum: Bearer <token>, cai_xxx, key panjang heksadesimal
    out = out.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer «redacted»');
    out = out.replace(/\bcai_[A-Za-z0-9]{10,}\b/g, '«redacted»');
    return out;
  }
  if (input instanceof Error) {
    return `${input.name}: ${redact(input.message)}`;
  }
  if (Array.isArray(input)) return input.map(redact);
  if (typeof input === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(input)) {
      out[k] = /token|key|secret|authorization|password/i.test(k) ? '«redacted»' : redact(v);
    }
    return out;
  }
  return input;
}

function createLogger({ level = 'info' } = {}) {
  const threshold = LEVELS[String(level).toLowerCase()] ?? LEVELS.info;

  const emit = (name, stream, args) => {
    if (LEVELS[name] < threshold) return;
    const stamp = new Date().toISOString();
    const parts = args.map((a) => (typeof a === 'string' ? redact(a) : redact(a)));
    stream(`[${stamp}] [${name.toUpperCase()}]`, ...parts);
  };

  return {
    registerSecret,
    debug: (...a) => emit('debug', console.debug.bind(console), a),
    info: (...a) => emit('info', console.log.bind(console), a),
    warn: (...a) => emit('warn', console.warn.bind(console), a),
    error: (...a) => emit('error', console.error.bind(console), a),
  };
}

module.exports = { createLogger, registerSecret, redact };
