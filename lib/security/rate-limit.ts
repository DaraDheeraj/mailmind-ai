import { rateLimited } from "@/lib/errors";

interface RateLimitRecord {
  timestamps: number[];
}

const rateLimitStore = new Map<string, RateLimitRecord>();
const MAX_STORE_KEYS = 2000;

function pruneExpired(now: number, windowMs: number): void {
  if (rateLimitStore.size <= MAX_STORE_KEYS) return;
  const cutoff = now - windowMs;
  for (const [k, rec] of rateLimitStore.entries()) {
    const active = rec.timestamps.filter((ts) => ts > cutoff);
    if (active.length === 0) {
      rateLimitStore.delete(k);
    } else {
      rec.timestamps = active;
    }
  }
}

/**
 * In-memory sliding-window rate limiter for serverless route protection.
 */
export function checkRateLimit(
  key: string,
  limit: number = 60,
  windowMs: number = 60_000
): { allowed: boolean; remaining: number; resetMs: number } {
  const now = Date.now();
  const windowStart = now - windowMs;

  pruneExpired(now, windowMs);

  let record = rateLimitStore.get(key);
  if (!record) {
    record = { timestamps: [] };
    rateLimitStore.set(key, record);
  }

  record.timestamps = record.timestamps.filter((ts) => ts > windowStart);

  if (record.timestamps.length >= limit) {
    const oldest = record.timestamps[0] ?? now;
    const resetMs = oldest + windowMs - now;
    return { allowed: false, remaining: 0, resetMs: Math.max(0, resetMs) };
  }

  record.timestamps.push(now);
  return {
    allowed: true,
    remaining: limit - record.timestamps.length,
    resetMs: windowMs,
  };
}

/**
 * Derives a stable rate-limit bucket key scoped to userId (preferred) or client IP.
 */
export function rateLimitKey(req: Request, scope: string, userId?: string): string {
  if (userId) return `${scope}:user:${userId}`;
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  const ip = fwd || realIp || "anonymous";
  return `${scope}:ip:${ip}`;
}

/**
 * Checks sliding-window rate limit and throws AppError(RATE_LIMITED, 429) if exceeded.
 */
export function enforceRateLimit(
  req: Request,
  scope: string,
  options?: { userId?: string; limit?: number; windowMs?: number }
): { remaining: number; resetMs: number } {
  const limit = options?.limit ?? 60;
  const windowMs = options?.windowMs ?? 60_000;
  const key = rateLimitKey(req, scope, options?.userId);
  const res = checkRateLimit(key, limit, windowMs);
  if (!res.allowed) {
    const retryAfterSec = Math.max(1, Math.ceil(res.resetMs / 1000));
    throw rateLimited(`Rate limit exceeded. Retry in ${retryAfterSec}s.`, {
      retryAfterSec,
      scope,
    });
  }
  return { remaining: res.remaining, resetMs: res.resetMs };
}

/** Clears rate-limit state (test helper). */
export function resetRateLimitStore(): void {
  rateLimitStore.clear();
}
