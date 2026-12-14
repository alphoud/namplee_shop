import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import { getEnv } from '@/config/env'
import * as schema from './schema'

export type CommerceDb = NodePgDatabase<typeof schema>

let sharedPool: Pool | null = null
let sharedDb: CommerceDb | null = null

export function createPgPool(connectionString: string): Pool {
  return new Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  })
}

export function getCommercePool(): Pool {
  if (!sharedPool) {
    sharedPool = createPgPool(getEnv().DATABASE_URL)
  }
  return sharedPool
}

export function getCommerceDb(): CommerceDb {
  if (!sharedDb) {
    sharedDb = drizzle(getCommercePool(), { schema })
  }
  return sharedDb
}

export async function closeCommercePool(): Promise<void> {
  if (sharedPool) {
    await sharedPool.end()
    sharedPool = null
    sharedDb = null
  }
}
