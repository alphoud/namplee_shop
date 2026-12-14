import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { postgresAdapter } from '@payloadcms/db-postgres'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { s3Storage } from '@payloadcms/storage-s3'
import { fr } from '@payloadcms/translations/languages/fr'
import { buildConfig } from 'payload'
import sharp from 'sharp'
import { Admins } from './collections/admins'
import { Ingredients, ProductVariants, Products } from './collections/catalog'
import {
  JournalPosts,
  KbArticles,
  LegalDocuments,
  MessageTemplates,
  Pages,
} from './collections/content'
import { Couriers, DeliveryProviders, DeliveryZones } from './collections/logistics'
import { Categories, Media } from './collections/media'
import { BusinessProfile, ShopSettings } from './globals/settings'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const databaseUrl =
  process.env.DATABASE_URL ?? 'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee'
const payloadSecret =
  process.env.PAYLOAD_SECRET ?? 'build-time-placeholder-secret-at-least-32-chars'

const s3Enabled = Boolean(
  process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID && process.env.S3_SECRET_ACCESS_KEY,
)

export default buildConfig({
  secret: payloadSecret,
  admin: {
    user: Admins.slug,
    importMap: {
      baseDir: path.resolve(dirname, '../../../..'),
      importMapFile: path.resolve(dirname, '../../../app/(payload)/admin/importMap.js'),
    },
    components: {
      beforeDashboard: ['@/components/atelier/AtelierBanner'],
    },
    meta: {
      titleSuffix: " — Atelier Namp'lee",
    },
  },
  i18n: {
    supportedLanguages: { fr },
    fallbackLanguage: 'fr',
  },
  localization: {
    locales: [
      { label: 'Français', code: 'fr' },
      { label: 'Wolof', code: 'wo' },
    ],
    defaultLocale: 'fr',
    fallback: true,
  },
  collections: [
    Admins,
    Products,
    ProductVariants,
    Ingredients,
    Categories,
    Media,
    Pages,
    JournalPosts,
    LegalDocuments,
    KbArticles,
    MessageTemplates,
    DeliveryZones,
    Couriers,
    DeliveryProviders,
  ],
  globals: [BusinessProfile, ShopSettings],
  editor: lexicalEditor(),
  sharp,
  db: postgresAdapter({
    pool: {
      connectionString: databaseUrl,
    },
    schemaName: 'cms',
    idType: 'uuid',
    push: false,
    migrationDir: path.resolve(dirname, '../../../../migrations/cms'),
  }),
  plugins: s3Enabled
    ? [
        s3Storage({
          collections: {
            media: true,
          },
          bucket: process.env.S3_BUCKET ?? 'namplee-media',
          config: {
            endpoint: process.env.S3_ENDPOINT,
            region: process.env.S3_REGION ?? 'us-east-1',
            forcePathStyle: true,
            credentials: {
              accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
              secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
            },
          },
        }),
      ]
    : [],
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
})
