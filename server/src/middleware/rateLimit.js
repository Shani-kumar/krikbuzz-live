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

const memoryWindows = new Map();

/**
 * Generic sliding-window rate limiter backed by Redis when connected, or memory fallback.
 */
export async function checkRateLimit(key, limit, windowMs) {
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

export function checkChatRateLimit(userId, matchId, limit = 5, windowMs = 10000) {
  return checkRateLimit(`ratelimit:chat:${matchId}:${userId}`, limit, windowMs);
}

export function rateLimitByIp(scope, limit = 30, windowMs = 60000) {
  return async (req, res, next) => {
    if (config.nodeEnv === 'test') return next();
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const rl = await checkRateLimit(`ratelimit:${scope}:${ip}`, limit, windowMs);
    if (!rl.allowed) {
      return res.status(429).json({
        error: 'Too many requests. Please slow down.',
        retryAfterMs: rl.retryAfterMs,
      });
    }
    return next();
  };
}

export function resetRateLimitForTests() {
  memoryWindows.clear();
}
