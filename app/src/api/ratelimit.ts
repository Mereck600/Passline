/** Fixed-window rate limiter that reports what clients need for RateLimit-* headers. */
export interface Limit {
  max: number;
  windowMs: number;
}

export class WindowLimiter {
  private hits = new Map<string, { count: number; reset: number }>();
  constructor(readonly limit: Limit) {}

  take(key: string, now = Date.now()): { allowed: boolean; remaining: number; resetSeconds: number } {
    let h = this.hits.get(key);
    if (!h || h.reset <= now) {
      h = { count: 0, reset: now + this.limit.windowMs };
      this.hits.set(key, h);
      if (this.hits.size > 20000) for (const [k, v] of this.hits) if (v.reset <= now) this.hits.delete(k);
    }
    h.count++;
    return {
      allowed: h.count <= this.limit.max,
      remaining: Math.max(0, this.limit.max - h.count),
      resetSeconds: Math.max(1, Math.ceil((h.reset - now) / 1000)),
    };
  }
}
