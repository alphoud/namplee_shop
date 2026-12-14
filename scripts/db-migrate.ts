import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { getPayload } from 'payload'
import { Pool } from 'pg'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(dirname, '..')

async function runMigrations(): Promise<void> {
  const connectionString = process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('DATABASE_URL_DIRECT ou DATABASE_URL est obligatoire pour db:migrate')
  }

  // Assure que Payload utilise également la connexion directe pour les migrations
  process.env.DATABASE_URL = connectionString

  const pool = new Pool({ connectionString })
  try {
    console.log('[db:migrate] Vérification des schémas cms, commerce, auth...')
    await pool.query(`
      CREATE SCHEMA IF NOT EXISTS cms;
      CREATE SCHEMA IF NOT EXISTS commerce;
      CREATE SCHEMA IF NOT EXISTS auth;
    `)

    console.log('[db:migrate] 1/2 — Application des migrations Payload (schéma cms)...')
    const { default: payloadConfig } = await import('../payload.config')
    const payload = await getPayload({ config: payloadConfig })
    await payload.db.migrate()
    if (typeof payload.db.destroy === 'function') {
      await payload.db.destroy()
    }

    console.log('[db:migrate] 2/2 — Application des migrations Drizzle (schémas commerce & auth)...')
    const db = drizzle(pool)
    await migrate(db, {
      migrationsFolder: path.resolve(rootDir, 'migrations/commerce'),
      migrationsTable: '__drizzle_migrations',
      migrationsSchema: 'commerce',
    })

    console.log('[db:migrate] Toutes les migrations ont été appliquées avec succès.')
  } finally {
    await pool.end()
  }
}

runMigrations()
  .then(() => {
    process.exit(0)
  })
  .catch((error) => {
    console.error('[db:migrate] Échec des migrations :', error)
    process.exit(1)
  })
