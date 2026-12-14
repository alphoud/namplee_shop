import { sql } from 'drizzle-orm'
import type { CommerceDb } from '@/adapters/db/drizzle/client'
import type { RateLimitDecision, RateLimiter } from '@/modules/shared'

/**
 * Limitation de débit persistante sur PostgreSQL (commerce.rate_limit_buckets) — MVP (§3.1, §4.5).
 * Incrément atomique par fenêtre fixe via INSERT ... ON CONFLICT DO UPDATE.
 */
export class PostgresRateLimiter implements RateLimiter {
  constructor(private readonly db: CommerceDb) {}

  public async consume(key: string, limit: number, windowSec: number): Promise<RateLimitDecision> {
    const res = await this.db.execute<{ count: number; retry_after_sec: number }>(sql`
      INSERT INTO commerce.rate_limit_buckets (key, window_start, count)
      VALUES (${key}, now(), 1)
      ON CONFLICT (key) DO UPDATE
        SET count = CASE
              WHEN commerce.rate_limit_buckets.window_start + (${windowSec} || ' seconds')::interval <= now()
                THEN 1
              ELSE commerce.rate_limit_buckets.count + 1
            END,
            window_start = CASE
              WHEN commerce.rate_limit_buckets.window_start + (${windowSec} || ' seconds')::interval <= now()
                THEN now()
              ELSE commerce.rate_limit_buckets.window_start
            END
      RETURNING
        count,
        GREATEST(
          0,
          CEIL(EXTRACT(EPOCH FROM (window_start + (${windowSec} || ' seconds')::interval - now())))
        )::int AS retry_after_sec
    `)

    const row = res.rows[0]
    const count = row?.count ?? 1
    const allowed = count <= limit

    return {
      allowed,
      remaining: Math.max(0, limit - count),
      retryAfterSec: allowed ? 0 : Math.max(1, row?.retry_after_sec ?? windowSec),
    }
  }
}
