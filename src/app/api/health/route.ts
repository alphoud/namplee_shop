import { NextResponse } from 'next/server'
import { getCommercePool } from '@/adapters/db/drizzle/client'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const pool = getCommercePool()
    await pool.query('SELECT 1')

    const [cmsRes, commerceRes, deadOutboxRes, lastTickRes] = await Promise.all([
      pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM cms.payload_migrations WHERE batch >= 0`,
      ),
      pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM commerce.__drizzle_migrations`,
      ),
      pool.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM commerce.outbox_events WHERE status = 'dead'`,
      ),
      pool.query<{ finished_at: Date | null }>(
        `SELECT finished_at FROM commerce.scheduled_job_runs WHERE job_name = 'tick' AND status = 'ok' ORDER BY finished_at DESC NULLS LAST LIMIT 1`,
      ),
    ])

    return NextResponse.json(
      {
        status: 'ok',
        database: 'up',
        migrations: {
          cms: Number(cmsRes.rows[0]?.count ?? 0),
          commerce: Number(commerceRes.rows[0]?.count ?? 0),
        },
        ops: {
          deadOutboxCount: Number(deadOutboxRes.rows[0]?.count ?? 0),
          lastTickAt: lastTickRes.rows[0]?.finished_at?.toISOString() ?? null,
        },
        timestamp: new Date().toISOString(),
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      },
    )
  } catch {
    return NextResponse.json(
      {
        status: 'error',
        database: 'down',
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: { 'Cache-Control': 'no-store' },
      },
    )
  }
}
