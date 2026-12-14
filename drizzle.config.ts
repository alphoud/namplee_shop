import { defineConfig } from 'drizzle-kit'

const databaseUrl =
  process.env.DATABASE_URL_DIRECT ??
  process.env.DATABASE_URL ??
  'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee'

export default defineConfig({
  schema: './src/adapters/db/drizzle/schema/index.ts',
  out: './migrations/commerce',
  dialect: 'postgresql',
  schemaFilter: ['commerce', 'auth'],
  migrations: {
    table: '__drizzle_migrations',
    schema: 'commerce',
  },
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
})
