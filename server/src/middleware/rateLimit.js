import Redis from 'ioredis';
import { config } from '../config.js';

let redisClient = null;
let redisReady = false;

if (config.redisUrl && config.nodeEnv !== 'test') {
  redisClient = new Redis(config.redisUrl, {
    lazyConnect: true,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  redisClient.on('error', () => {
    redisReady = false;
  });
  redisClient
    .connect()
    .then(() => {
      redisReady = true;
    })
    .catch(() => {
      redisReady = false;
    });
}

// In-memory sliding window fallback: Map<key, number[]>
const memoryWindows = new Map();

/**
 * Sliding window rate limiter: max 5 messages per 10 seconds per user.
 * Uses Redis sorted set when available, otherwise in-memory timestamps.
 */
export async function checkChatRateLimit(userId, matchId, limit = 5, windowMs = 10000) {
  const key = `ratelimit:chat:${matchId}:${userId}`;
  const now = Date.now();
  const windowStart = now - windowMs;

  if (redisClient && redisReady) {
    try {
      const multi = redisClient.multi();
      multi.zremrangebyscore(key, 0, windowStart);
      multi.zcard(key);
      multi.zadd(key, now, `${now}-${Math.random()}`);
      multi.pexpire(key, windowMs);
      const results = await multi.exec();
      const countBefore = results?.[1]?.[1] ?? 0;
      if (countBefore >= limit) {
        return { allowed: false, retryAfterMs: windowMs };
      }
      return { allowed: true };
    } catch {
      // Fall through to memory
    }
  }

  const timestamps = (memoryWindows.get(key) || []).filter((ts) => ts > windowStart);
  if (timestamps.length >= limit) {
    const oldest = timestamps[0];
    return { allowed: false, retryAfterMs: Math.max(500, oldest + windowMs - now) };
  }
  timestamps.push(now);
  memoryWindows.set(key, timestamps);
  return { allowed: true };
}

export function resetRateLimitForTests() {
  memoryWindows.clear();
}
