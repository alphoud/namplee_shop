import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3'
import { drizzle } from 'drizzle-orm/node-postgres'
import { getPayload, type Payload } from 'payload'
import { Pool } from 'pg'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import * as schema from '@/adapters/db/drizzle/schema'
import { DrizzleUnitOfWork } from '@/adapters/db/drizzle/unit-of-work'
import { InventoryService } from '@/modules/inventory'
import { uuidv7 } from '@/modules/shared'

export const E2E_DB_URL =
  process.env.DATABASE_URL ?? 'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee'

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

async function ensureLocalS3Bucket(): Promise<void> {
  const endpoint = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000'
  const bucket = process.env.S3_BUCKET ?? 'namplee-media'
  const s3 = new S3Client({
    endpoint,
    region: process.env.S3_REGION ?? 'us-east-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'namplee',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'namplee_local_dev',
    },
  })
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }))
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket })).catch(() => undefined)
  }
}

async function ensureMediaId(payload: Payload): Promise<string> {
  const existing = await payload.find({
    collection: 'media',
    where: { alt: { equals: 'Pot de chantilly Namplee E2E' } },
    limit: 1,
    overrideAccess: true,
  })
  if (existing.docs[0]) {
    return String(existing.docs[0].id)
  }
  const buf = Buffer.from(TINY_PNG_BASE64, 'base64')
  const created = await payload.create({
    collection: 'media',
    locale: 'fr',
    data: { alt: 'Pot de chantilly Namplee E2E' },
    file: {
      data: buf,
      mimetype: 'image/png',
      name: `e2e-pot-${uuidv7().slice(-6)}.png`,
      size: buf.length,
    },
    overrideAccess: true,
  })
  return String(created.id)
}

/**
 * Initialise de manière idempotente le produit dédié en stock `e2e-karite-cacao`
 * sans jamais modifier le produit épuisé `e2e-karite-epuise` utilisé par E2E-03.
 */
export async function setupInStockE2eProduct(): Promise<{
  readonly pool: Pool
  readonly db: ReturnType<typeof drizzle<typeof schema>>
  readonly payload: Payload
  readonly productSlug: string
  readonly variantId: string
}> {
  process.env.DATABASE_URL = E2E_DB_URL
  await ensureLocalS3Bucket()

  const pool = new Pool({ connectionString: E2E_DB_URL, max: 5 })
  const db = drizzle(pool, { schema })
  await db.delete(schema.rateLimitBuckets)

  const { default: config } = await import('../../../payload.config')
  const payload = await getPayload({ config })

  const slug = 'e2e-karite-cacao'
  const sku = 'NMP-E2E-CKC'

  const ingRes = await payload.find({
    collection: 'ingredients',
    where: { inci_name: { equals: 'Butyrospermum Parkii Butter' } },
    limit: 1,
    overrideAccess: true,
  })
  const ingredientId = String(ingRes.docs[0]!.id)
  const mediaId = await ensureMediaId(payload)

  const foundProd = await payload.find({
    collection: 'products',
    where: { slug: { equals: slug } },
    limit: 1,
    overrideAccess: true,
  })

  let productId: string
  if (foundProd.docs[0]) {
    productId = String(foundProd.docs[0].id)
  } else {
    const createdProd = await payload.create({
      collection: 'products',
      locale: 'fr',
      data: {
        slug,
        code: 'E2E-CKC',
        status: 'draft',
        name: 'Chantilly E2E Karité & Cacao',
        tagline: 'Chantilly fondante au beurre de karité pur et cacao brut.',
        short_description: 'Pur karité fouetté artisanalement à Dakar avec cacao brut et coco.',
        description:
          'Notre chantilly de karité artisanale fouettée à la main à Dakar nourrit la peau durablement.',
        for_whom: ['corps', 'toute_la_famille'],
        needs: ['hydratation', 'nutrition'],
        benefits: [{ text: 'Hydrate intensément et adoucit la peau' }],
        usage: 'Appliquer une noisette sur peau propre après la douche.',
        precautions: 'Usage externe uniquement. Conserver à l’abri de la chaleur.',
        composition: [ingredientId],
        key_ingredients: [ingredientId],
        composition_complete: true,
        gallery: [mediaId],
        merch_position: 10,
        made_in: 'Sénégal',
      },
      overrideAccess: true,
    })
    productId = String(createdProd.id)
  }

  const foundVar = await payload.find({
    collection: 'product_variants',
    where: { sku: { equals: sku } },
    limit: 1,
    overrideAccess: true,
  })

  let variantId: string
  if (foundVar.docs[0]) {
    variantId = String(foundVar.docs[0].id)
  } else {
    const createdVar = await payload.create({
      collection: 'product_variants',
      locale: 'fr',
      data: {
        product: productId,
        sku,
        format_label: 'Pot 250 g',
        packaging: 'bocal_verre',
        net_quantity: 250,
        unit: 'g',
        price_xof: 6000,
        is_default: true,
        position: 1,
        status: 'active',
      },
      overrideAccess: true,
    })
    variantId = String(createdVar.id)
  }

  await payload.update({
    collection: 'products',
    id: productId,
    locale: 'fr',
    data: { status: 'active' },
    overrideAccess: true,
  })

  const uow = new DrizzleUnitOfWork(db)
  const invRepo = new DrizzleInventoryRepository(db)
  const invService = new InventoryService(uow, invRepo)
  await invRepo.ensureLevel(variantId, sku)
  const avail = await invRepo.getAvailability([variantId])
  if ((avail.get(variantId)?.available ?? 0) < 15) {
    await invService.recordProductionBatch({
      variantId,
      quantity: 20,
      lotCode: `LOT-E2E-${uuidv7().slice(-6)}`,
      producedOn: '2026-12-14',
      createdByAdminId: 'e2e-fixture',
    })
  }

  return { pool, db, payload, productSlug: slug, variantId }
}

export async function teardownE2eResources(_payload: Payload | undefined, pool: Pool | undefined) {
  if (pool) {
    await pool.end()
  }
}
