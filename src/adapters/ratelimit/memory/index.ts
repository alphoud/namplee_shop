import type { Clock, RateLimitDecision, RateLimiter } from '@/modules/shared'

interface Bucket {
  windowStartMs: number
  count: number
}

export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, Bucket>()

  constructor(private readonly clock: Clock) {}

  public async consume(key: string, limit: number, windowSec: number): Promise<RateLimitDecision> {
    const nowMs = this.clock.now().getTime()
    const windowMs = windowSec * 1000
    const existing = this.buckets.get(key)

    if (!existing || nowMs - existing.windowStartMs >= windowMs) {
      this.buckets.set(key, { windowStartMs: nowMs, count: 1 })
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSec: 0,
      }
    }

    if (existing.count >= limit) {
      const retryAfterMs = Math.max(0, existing.windowStartMs + windowMs - nowMs)
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.ceil(retryAfterMs / 1000),
      }
    }

    existing.count += 1
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSec: 0,
    }
  }
}
