/**
 * Seed de démonstration STRICTEMENT LOCAL (interdit hors APP_ENV=local).
 *
 * Prépare la base `namplee` pour un test manuel complet dans le navigateur :
 *  - nettoie les produits temporaires E2E (`e2e-*`),
 *  - téléverse les visuels produits réels dans RustFS S3,
 *  - active les 3 chantillys Namp'lee (2 en stock, 1 en rupture pour tester « Me prévenir »),
 *  - active l'assistante IA Arame (`assistant_enabled: true`),
 *  - crée 2 livreurs internes, le code promo `BIENVENUE10` (-10 %) et 3 comptes admin par rôle.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CreateBucketCommand, HeadBucketCommand, S3Client } from '@aws-sdk/client-s3'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { getPayload, type Payload } from 'payload'
import { Pool } from 'pg'
import { DrizzleInventoryRepository } from '@/adapters/db/drizzle/repositories/inventory-repository'
import * as schema from '@/adapters/db/drizzle/schema'
import { DrizzleUnitOfWork } from '@/adapters/db/drizzle/unit-of-work'
import { InventoryService } from '@/modules/inventory'
import { uuidv7 } from '@/modules/shared'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(dirname, '..')

async function ensureLocalS3Bucket(): Promise<void> {
  const endpoint = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000'
  const bucket = process.env.S3_BUCKET ?? 'namplee-media'
  const s3 = new S3Client({
    endpoint,
    region: process.env.S3_REGION ?? 'us-east-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'namplee_minio',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'namplee_minio_local',
    },
  })
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }))
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket })).catch(() => undefined)
  }
}

async function ensureBrandMedia(
  payload: Payload,
  relativePath: string,
  alt: string,
): Promise<string> {
  const existing = await payload.find({
    collection: 'media',
    where: { alt: { equals: alt } },
    limit: 1,
    overrideAccess: true,
  })
  if (existing.docs[0]) {
    return String(existing.docs[0].id)
  }

  const absPath = path.resolve(rootDir, relativePath)
  const data = await fs.readFile(absPath)
  const fileName = path.basename(absPath)
  const created = await payload.create({
    collection: 'media',
    locale: 'fr',
    data: { alt },
    file: {
      data,
      mimetype: 'image/jpeg',
      name: fileName,
      size: data.length,
    },
    overrideAccess: true,
  })
  return String(created.id)
}

async function ensureAdmin(
  payload: Payload,
  input: {
    readonly email: string
    readonly password: string
    readonly name: string
    readonly role: 'owner' | 'manager' | 'atelier'
    readonly phone: string
  },
): Promise<void> {
  const existing = await payload.find({
    collection: 'admins',
    where: { email: { equals: input.email } },
    limit: 1,
    overrideAccess: true,
  })
  if (!existing.docs[0]) {
    await payload.create({
      collection: 'admins',
      data: {
        email: input.email,
        password: input.password,
        name: input.name,
        role: input.role,
        phone_e164: input.phone,
        active: true,
      },
      overrideAccess: true,
    })
  }
}

async function ensureCourier(
  payload: Payload,
  name: string,
  phoneE164: string,
): Promise<void> {
  const existing = await payload.find({
    collection: 'couriers',
    where: { phone_e164: { equals: phoneE164 } },
    limit: 1,
    overrideAccess: true,
  })
  if (!existing.docs[0]) {
    await payload.create({
      collection: 'couriers',
      data: {
        name,
        phone_e164: phoneE164,
        type: 'internal',
        active: true,
      },
      overrideAccess: true,
    })
  }
}

async function runDemoLocalSeed(): Promise<void> {
  const appEnv = process.env.APP_ENV ?? 'local'
  if (appEnv !== 'local') {
    throw new Error(
      `[db:seed:demo] Refusé : ce script est strictement réservé à APP_ENV=local (reçu: ${appEnv}).`,
    )
  }

  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error('[db:seed:demo] DATABASE_URL manquant.')
  }

  await ensureLocalS3Bucket()
  const { default: payloadConfig } = await import('../payload.config')
  const payload = await getPayload({ config: payloadConfig })
  const pool = new Pool({ connectionString })
  const db = drizzle(pool, { schema })

  try {
    console.log('[db:seed:demo] 1/5 — Nettoyage des produits temporaires E2E...')
    const allProducts = await payload.find({
      collection: 'products',
      limit: 100,
      overrideAccess: true,
    })
    for (const doc of allProducts.docs as unknown as Array<{ id: string; slug?: string }>) {
      if (doc.slug && doc.slug.toLowerCase().startsWith('e2e-')) {
        const vars = await payload.find({
          collection: 'product_variants',
          where: { product: { equals: doc.id } },
          limit: 50,
          overrideAccess: true,
        })
        for (const v of vars.docs) {
          await payload.delete({
            collection: 'product_variants',
            id: String(v.id),
            overrideAccess: true,
          })
        }
        await payload.delete({
          collection: 'products',
          id: String(doc.id),
          overrideAccess: true,
        })
      }
    }

    console.log('[db:seed:demo] 2/5 — Upload des visuels Namp’lee & activation des 3 chantillys...')
    const [imgCkc, imgK8h, imgKhd] = await Promise.all([
      ensureBrandMedia(
        payload,
        'docs/assets/brand/flyer-chantilly-cacao-karite-coco.jpg',
        'Chantilly de karité, cacao brut et coco vierge Namp’lee',
      ),
      ensureBrandMedia(
        payload,
        'docs/assets/brand/flyer-chantilly-karite-8-huiles.jpg',
        'Chantilly de karité aux 8 huiles végétales Namp’lee',
      ),
      ensureBrandMedia(
        payload,
        'docs/assets/brand/flyer-chantilly-karite-houd-8-huiles.jpg',
        'Chantilly de karité parfumée au houd et enrichie aux 8 huiles Namp’lee',
      ),
    ])

    const demoProducts = [
      {
        slug: 'chantilly-karite-cacao-coco',
        mediaId: imgCkc,
        priceXof: 6000,
        formatLabel: 'Bocal verre 250 g',
        targetStock: 25,
        scent: 'Notes douces de cacao brut et coco vierge',
        texture: 'Chantilly fouettée aérienne et fondante',
      },
      {
        slug: 'chantilly-karite-8-huiles',
        mediaId: imgK8h,
        priceXof: 5000,
        formatLabel: 'Pot 250 g',
        targetStock: 18,
        scent: 'Végétal naturel (touloucouna & nigelle)',
        texture: 'Chantilly riche et souple, corps & cheveux',
      },
      {
        slug: 'chantilly-karite-houd-8-huiles',
        mediaId: imgKhd,
        priceXof: 6500,
        formatLabel: 'Pot 250 g (démo rupture)',
        targetStock: 0,
        scent: 'Parfum chaud et boisé au houd (encens)',
        texture: 'Chantilly onctueuse aux 8 huiles',
      },
    ]

    const uow = new DrizzleUnitOfWork(db)
    const invRepo = new DrizzleInventoryRepository(db)
    const invService = new InventoryService(uow, invRepo)

    for (const item of demoProducts) {
      const found = await payload.find({
        collection: 'products',
        where: { slug: { equals: item.slug } },
        limit: 1,
        overrideAccess: true,
      })
      const product = found.docs[0]
      if (!product) continue
      const productId = String(product.id)

      const vars = await payload.find({
        collection: 'product_variants',
        where: { product: { equals: productId } },
        limit: 10,
        overrideAccess: true,
      })
      let firstVar = vars.docs[0] as unknown as { id: string; sku: string } | undefined
      if (!firstVar) {
        const createdVar = await payload.create({
          collection: 'product_variants',
          locale: 'fr',
          data: {
            product: productId,
            sku: `NMP-DEMO-${item.slug.slice(0, 6).toUpperCase()}`,
            format_label: item.formatLabel,
            packaging: 'autre',
            net_quantity: 250,
            unit: 'g',
            price_xof: item.priceXof,
            status: 'active',
            is_default: true,
            position: 1,
          },
          overrideAccess: true,
        })
        firstVar = {
          id: String(createdVar.id),
          sku: String((createdVar as unknown as { sku: string }).sku),
        }
      } else {
        await payload.update({
          collection: 'product_variants',
          id: String(firstVar.id),
          locale: 'fr',
          data: {
            format_label: item.formatLabel,
            net_quantity: 250,
            unit: 'g',
            price_xof: item.priceXof,
            status: 'active',
            is_default: true,
          },
          overrideAccess: true,
        })
      }

      await invRepo.ensureLevel(String(firstVar.id), firstVar.sku)
      const availMap = await invRepo.getAvailability([String(firstVar.id)])
      const currentAvail = availMap.get(String(firstVar.id))?.available ?? 0
      if (item.targetStock > currentAvail) {
        await invService.recordProductionBatch({
          variantId: String(firstVar.id),
          quantity: item.targetStock - currentAvail,
          lotCode: `LOT-DEMO-${firstVar.sku.slice(-4)}-${uuidv7().slice(-4)}`,
          producedOn: '2026-12-14',
          paoMonths: 12,
          notes: 'Fournée de démonstration locale',
          createdByAdminId: 'demo-local-seed',
        })
      }

      await payload.update({
        collection: 'products',
        id: productId,
        locale: 'fr',
        data: {
          usage:
            'Prélevez une noisette dans la paume, chauffez légèrement entre vos mains puis massez sur peau propre ou pointes sèches.',
          precautions:
            'Usage externe uniquement. Éviter le contact avec les yeux. Conserver à l’abri de la chaleur.',
          storage_advice:
            'Se ramollit naturellement par forte chaleur : placez quelques minutes au frais pour retrouver sa tenue fouettée.',
          scent: item.scent,
          texture: item.texture,
          composition_complete: true,
          gallery: [item.mediaId],
          status: 'active',
        },
        overrideAccess: true,
      })
    }

    console.log('[db:seed:demo] 3/5 — Activation assistante Arame & réglages locaux...')
    await payload.updateGlobal({
      slug: 'shop_settings',
      locale: 'fr',
      data: {
        assistant_enabled: true,
        contact_email: 'owner@namplee.local',
        announcement_bar: 'Livraison Dakar 24–48 h · Offerte dès 10 000 F CFA · Code BIENVENUE10 (-10 %)',
      },
      overrideAccess: true,
    })

    console.log('[db:seed:demo] 4/5 — Livreurs internes & comptes admins locaux...')
    await ensureCourier(payload, 'Mamadou Fall', '+221770001101')
    await ensureCourier(payload, 'Ousmane Ndiaye', '+221770001102')

    const localPwd = 'NampleeLocal!2026'
    await ensureAdmin(payload, {
      email: 'owner@namplee.local',
      password: localPwd,
      name: 'Propriétaire Namp’lee',
      role: 'owner',
      phone: '+221760210000',
    })
    await ensureAdmin(payload, {
      email: 'manager@namplee.local',
      password: localPwd,
      name: 'Manager Namp’lee',
      role: 'manager',
      phone: '+221781927171',
    })
    await ensureAdmin(payload, {
      email: 'atelier@namplee.local',
      password: localPwd,
      name: 'Atelier Namp’lee',
      role: 'atelier',
      phone: '+221770009999',
    })

    console.log('[db:seed:demo] 5/5 — Code avantage de démo BIENVENUE10 (-10 %) & nettoyage rate limit...')
    const [existingPromo] = await db
      .select()
      .from(schema.promotions)
      .where(eq(schema.promotions.code, 'BIENVENUE10'))
      .limit(1)
    if (!existingPromo) {
      await db.insert(schema.promotions).values({
        id: uuidv7(),
        code: 'BIENVENUE10',
        label: 'Offre de bienvenue (-10 %)',
        discountType: 'percentage_bps',
        discountValue: 1000,
        minSubtotalXof: 5000,
        maxDiscountXof: 3000,
        usageLimit: 500,
        usageCount: 0,
        perCustomerLimit: 5,
        active: true,
        createdByAdminId: 'demo-local-seed',
      })
    }
    await db.delete(schema.rateLimitBuckets)

    console.log('[db:seed:demo] Environnement de démo locale prêt !')
  } finally {
    if (typeof payload.db.destroy === 'function') {
      await payload.db.destroy()
    }
    await pool.end()
  }
}

runDemoLocalSeed()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('[db:seed:demo] Erreur :', error)
    process.exit(1)
  })
