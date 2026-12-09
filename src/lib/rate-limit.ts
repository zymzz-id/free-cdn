/**
 * Sliding-window rate limiting.
 *
 * In-memory implementation is always available. Upstash Redis is NOT
 * imported here when its env is empty — the limiter is purely local, which
 * is correct for a single instance. A future multi-instance deployment can
 * swap the backend behind the same `check()` contract.
 */

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds to wait before retrying (0 when allowed). */
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private lastCleanup = Date.now();

  constructor(private readonly defaultLimit: number = 100) {}

  async check(
    key: string,
    limit: number = this.defaultLimit,
    windowMs: number = 60_000,
  ): Promise<RateLimitResult> {
    const now = Date.now();
    this.cleanupIfNeeded(now, windowMs);

    const timestamps = this.hits.get(key) ?? [];
    // Keep only hits inside the current window.
    const fresh = timestamps.filter((t) => now - t < windowMs);
    if (fresh.length >= limit) {
      const oldest = fresh[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + windowMs - now) / 1000),
      );
      this.hits.set(key, fresh);
      return { allowed: false, retryAfterSeconds };
    }
    fresh.push(now);
    this.hits.set(key, fresh);
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Drop keys whose newest hit is older than the window. Runs at most once a minute. */
  private cleanupIfNeeded(now: number, windowMs: number): void {
    if (now - this.lastCleanup < 60_000) return;
    this.lastCleanup = now;
    for (const [key, timestamps] of this.hits) {
      const latest = timestamps[timestamps.length - 1];
      if (latest === undefined || now - latest >= windowMs) {
        this.hits.delete(key);
      }
    }
  }
}

/** Shared limiters (per-process). */
export const ipLimiter = new SlidingWindowRateLimiter(100);
export const apiKeyLimiter = new SlidingWindowRateLimiter(1000);

/**
 * Best-effort client IP: first entry of x-forwarded-for, then x-real-ip,
 * otherwise "unknown". Never throws.
 */
export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp?.trim()) return realIp.trim();
  return "unknown";
}
