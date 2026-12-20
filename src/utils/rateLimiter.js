'use strict';

/**
 * Sliding-window rate limiter per key (biasanya userId).
 * Mencegah satu pengguna membanjiri API AI.
 * Window dan kuota adalah bagian dari mekanisme limiter, bukan setting.
 */
const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS = 6;

class RateLimiter {
  constructor() {
    this.buckets = new Map(); // key -> number[] (timestamp)
  }

  /**
   * Cek tanpa memakai jatah.
   * @returns {{allowed: boolean, retryAfterMs: number, remaining: number}}
   */
  check(key) {
    const now = Date.now();
    const bucket = (this.buckets.get(key) || []).filter((t) => now - t < WINDOW_MS);
    this.buckets.set(key, bucket);

    if (bucket.length >= MAX_REQUESTS) {
      const retryAfterMs = Math.max(0, WINDOW_MS - (now - bucket[0]));
      return { allowed: false, retryAfterMs, remaining: 0 };
    }
    return { allowed: true, retryAfterMs: 0, remaining: MAX_REQUESTS - bucket.length };
  }

  /** Pakai satu jatah. */
  consume(key) {
    const now = Date.now();
    const bucket = (this.buckets.get(key) || []).filter((t) => now - t < WINDOW_MS);
    bucket.push(now);
    this.buckets.set(key, bucket);
    return MAX_REQUESTS - bucket.length;
  }

  /** Buang bucket yang sudah kedaluwarsa (dipanggil periodik). */
  sweep() {
    const now = Date.now();
    for (const [key, bucket] of this.buckets) {
      const alive = bucket.filter((t) => now - t < WINDOW_MS);
      if (alive.length === 0) this.buckets.delete(key);
      else this.buckets.set(key, alive);
    }
  }

  reset(key) {
    if (key === undefined) this.buckets.clear();
    else this.buckets.delete(key);
  }
}

module.exports = { RateLimiter, WINDOW_MS, MAX_REQUESTS };
