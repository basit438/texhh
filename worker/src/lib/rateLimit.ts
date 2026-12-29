import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import type { Env } from '../types/env';

interface Bucket {
  count: number;
  resetAt: number;
}

// Per-isolate fallback. Workers isolates are short-lived and not shared, so this
// only ever protects a single instance — Upstash is the real store.
const buckets = new Map<string, Bucket>();
const redisClients = new Map<string, Redis>();
const sharedLimiters = new Map<string, Ratelimit>();

function localRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { allowed: boolean; retryAfter: number } {
  const now = Date.now();

  if (buckets.size > 5000) {
    for (const [bucketKey, bucket] of buckets) {
      if (now > bucket.resetAt) buckets.delete(bucketKey);
    }
  }

  const bucket = buckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0 };
  }

  if (bucket.count >= limit) {
    return { allowed: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
  }

  bucket.count += 1;
  return { allowed: true, retryAfter: 0 };
}

function upstashConfig(env: Env): { url: string; token: string } | null {
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url, token } : null;
}

function getLimiter(env: Env, limit: number, windowMs: number): Ratelimit | null {
  const config = upstashConfig(env);
  if (!config) return null;

  const configKey = `${config.url}:${limit}:${windowMs}`;
  const existing = sharedLimiters.get(configKey);
  if (existing) return existing;

  const redisKey = `${config.url}:${config.token}`;
  let redis = redisClients.get(redisKey);
  if (!redis) {
    redis = new Redis({ url: config.url, token: config.token });
    redisClients.set(redisKey, redis);
  }

  const limiter = new Ratelimit({
    redis,
    prefix: `techchasers:${limit}:${windowMs}`,
    limiter: Ratelimit.slidingWindow(limit, `${Math.ceil(windowMs / 1000)} s`),
  });
  sharedLimiters.set(configKey, limiter);
  return limiter;
}

/**
 * Shared, serverless-safe rate limiting through Upstash Redis. Local memory is
 * retained only for development (or a Redis outage) when the two Upstash
 * bindings are absent.
 */
export async function rateLimit(
  env: Env,
  key: string,
  limit: number,
  windowMs: number,
): Promise<{ allowed: boolean; retryAfter: number }> {
  const limiter = getLimiter(env, limit, windowMs);
  if (!limiter) return localRateLimit(key, limit, windowMs);

  try {
    const result = await limiter.limit(key);
    return {
      allowed: result.success,
      retryAfter: result.success
        ? 0
        : Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)),
    };
  } catch (error) {
    // Availability should not turn a Redis outage into a storefront outage.
    console.error('Upstash rate limit failed; using temporary local fallback:', error);
    return localRateLimit(key, limit, windowMs);
  }
}

export function getClientIp(request: Request): string {
  const cfConnectingIp = request.headers.get('cf-connecting-ip');
  if (cfConnectingIp) return cfConnectingIp.trim();

  const forwardedFor = request.headers.get('x-forwarded-for');
  if (forwardedFor) return forwardedFor.split(',')[0]?.trim() || 'unknown';

  return request.headers.get('x-real-ip') || 'unknown';
}
