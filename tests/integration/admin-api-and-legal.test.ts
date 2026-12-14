import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { NextRequest } from 'next/server'
import { getPayload, type Payload } from 'payload'
import { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { closeCommercePool } from '@/adapters/db/drizzle/client'
import * as schema from '@/adapters/db/drizzle/schema'
import { GET as getDashboard } from '@/app/api/admin/dashboard/route'
import { POST as postPrivacy } from '@/app/api/admin/privacy/customer/route'
import { resetContainer } from '@/config/container'
import { resetEnvCache } from '@/config/env'
import { uuidv7 } from '@/modules/shared'

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://namplee:namplee_local_dev@127.0.0.1:5433/namplee_test'

let pool: Pool
let db: ReturnType<typeof drizzle<typeof schema>>
let payload: Payload
let ownerToken = ''
let atelierToken = ''

describe('API Admin RBAC HTTP (T-SEC-01) & Export/Anonymisation RGPD/CDP (§12.6 / §17 1.13)', () => {
  beforeAll(async () => {
    process.env.APP_ENV = 'local'
    process.env.APP_ROLE = 'web'
    process.env.APP_BASE_URL = 'http://localhost:3000'
    process.env.DATABASE_URL = testDbUrl
    process.env.DATABASE_URL_DIRECT = testDbUrl
    process.env.PAYLOAD_SECRET =
      process.env.PAYLOAD_SECRET ?? 'integration-test-payload-secret-32chars!!'
    process.env.BETTER_AUTH_SECRET =
      process.env.BETTER_AUTH_SECRET ?? 'integration-test-better-auth-secret-32!!'
    process.env.S3_ENDPOINT = process.env.S3_ENDPOINT ?? 'http://127.0.0.1:9000'
    process.env.S3_REGION = process.env.S3_REGION ?? 'us-east-1'
    process.env.S3_BUCKET = process.env.S3_BUCKET ?? 'namplee-media'
    process.env.S3_ACCESS_KEY_ID = process.env.S3_ACCESS_KEY_ID ?? 'namplee'
    process.env.S3_SECRET_ACCESS_KEY = process.env.S3_SECRET_ACCESS_KEY ?? 'namplee_local_dev'
    process.env.MEDIA_PUBLIC_BASE_URL =
      process.env.MEDIA_PUBLIC_BASE_URL ?? 'http://127.0.0.1:9000/namplee-media'
    process.env.EMAIL_PROVIDER = process.env.EMAIL_PROVIDER ?? 'console'
    process.env.EMAIL_FROM = process.env.EMAIL_FROM ?? "Namp'lee <bonjour@namplee.sn>"
    process.env.JOBS_TICK_SECRET =
      process.env.JOBS_TICK_SECRET ?? 'integration-test-jobs-tick-secret-32!!'
    process.env.IP_HASH_SALT = process.env.IP_HASH_SALT ?? 'integration-test-ip-hash-salt-16'
    resetEnvCache()
    resetContainer()

    pool = new Pool({ connectionString: testDbUrl })
    db = drizzle(pool, { schema })
    const { default: config } = await import('../../payload.config')
    payload = await getPayload({ config })

    const uid = uuidv7().slice(-6)
    const ownerEmail = `owner-sec-${uid}@namplee.local`
    const atelierEmail = `atelier-sec-${uid}@namplee.local`
    const password = 'TestPassword2026!'

    await payload.create({
      collection: 'admins',
      data: { email: ownerEmail, password, name: 'Owner Test', role: 'owner', active: true },
      overrideAccess: true,
    })
    await payload.create({
      collection: 'admins',
      data: { email: atelierEmail, password, name: 'Atelier Test', role: 'atelier', active: true },
      overrideAccess: true,
    })

    const ownerLogin = await payload.login({
      collection: 'admins',
      data: { email: ownerEmail, password },
    })
    const atelierLogin = await payload.login({
      collection: 'admins',
      data: { email: atelierEmail, password },
    })

    ownerToken = ownerLogin.token ?? ''
    atelierToken = atelierLogin.token ?? ''
    expect(ownerToken.length).toBeGreaterThan(10)
    expect(atelierToken.length).toBeGreaterThan(10)
  })

  afterAll(async () => {
    await closeCommercePool()
    if (payload) {
      if (typeof payload.db.destroy === 'function') {
        await payload.db.destroy()
      }
      await (payload.db as unknown as { pool?: { end?: () => Promise<void> } }).pool?.end?.()
    }
    await pool.end()
  })

  it('T-SEC-01 HTTP : refuse /api/admin/dashboard sans session, autorise atelier sur dashboard mais refuse /api/admin/privacy/customer (owner uniquement)', async () => {
    // 1. Non authentifié -> 403 FORBIDDEN
    const unauthReq = new NextRequest('http://localhost:3000/api/admin/dashboard')
    const unauthRes = await getDashboard(unauthReq)
    expect(unauthRes.status).toBe(403)

    // 2. Session atelier -> 200 sur dashboard
    const atelierDashReq = new NextRequest('http://localhost:3000/api/admin/dashboard', {
      headers: { Authorization: `JWT ${atelierToken}` },
    })
    const atelierDashRes = await getDashboard(atelierDashReq)
    expect(atelierDashRes.status).toBe(200)
    const dashBody = (await atelierDashRes.json()) as { admin?: { role?: string } }
    expect(dashBody.admin?.role).toBe('atelier')

    // 3. Session atelier -> 403 sur /api/admin/privacy/customer (réservé owner)
    const atelierPrivacyReq = new NextRequest('http://localhost:3000/api/admin/privacy/customer', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `JWT ${atelierToken}`,
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ action: 'export', email: 'quelquun@example.com' }),
    })
    const atelierPrivacyRes = await postPrivacy(atelierPrivacyReq)
    expect(atelierPrivacyRes.status).toBe(403)
  })

  it("RGPD / CDP (§12.6) : l'owner exporte puis anonymise une cliente en préservant les totaux comptables OHADA", async () => {
    const uid = uuidv7().slice(-6)
    const phone = `+22177${String(Math.floor(1000000 + Math.random() * 8999999))}`
    const email = `privacy-${uid}@namplee.local`
    const orderId = uuidv7()
    const now = new Date()

    await db.insert(schema.orders).values({
      id: orderId,
      orderNumber: `NMP-PRIV-${uid}`,
      channel: 'web',
      locale: 'fr',
      status: 'delivered',
      buyerName: 'Mariama Ba',
      buyerPhoneE164: phone,
      buyerEmail: email,
      buyerCountryCode: 'SN',
      isForSomeoneElse: false,
      recipientName: 'Mariama Ba',
      recipientPhoneE164: phone,
      deliveryZoneId: 'DKR',
      deliveryZoneName: 'Dakar ville',
      deliveryCommune: 'Plateau',
      deliveryNeighborhood: 'Plateau',
      deliveryLandmark: 'Immeuble bleu face pharmacie',
      buyerConfirmedAt: now,
      recipientConfirmedAt: now,
      confirmationExpiresAt: now,
      payer: 'buyer',
      paymentMethod: 'cash_on_delivery',
      paymentTiming: 'on_delivery',
      paymentStatus: 'paid',
      subtotalXof: 6000,
      discountXof: 0,
      shippingFeeXof: 1000,
      taxIncludedXof: 0,
      totalXof: 7000,
      pricingSnapshot: {},
      termsVersion: '1.0.0',
      privacyVersion: '1.0.0',
      acceptedTermsAt: now,
      idempotencyKey: uuidv7(),
      requestFingerprint: `fp-priv-${uid}`,
      placedAt: now,
    })

    await db.insert(schema.backInStockRequests).values({
      id: uuidv7(),
      variantId: uuidv7(),
      channel: 'email',
      contact: email,
      locale: 'fr',
      status: 'waiting',
      consentAt: now,
      consentTextVersion: '1.0.0',
      unsubscribeTokenHash: `unsub-${uid}`,
    })

    // 1. Export JSON par owner
    const exportReq = new NextRequest('http://localhost:3000/api/admin/privacy/customer', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `JWT ${ownerToken}`,
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ action: 'export', phone, email }),
    })
    const exportRes = await postPrivacy(exportReq)
    expect(exportRes.status).toBe(200)
    const exported = (await exportRes.json()) as {
      orders: Array<{ orderNumber: string; buyerName: string; totalXof: number }>
      backInStockRequests: Array<{ contact: string }>
    }
    expect(exported.orders.some((o) => o.orderNumber === `NMP-PRIV-${uid}`)).toBe(true)
    expect(exported.backInStockRequests.some((b) => b.contact === email)).toBe(true)

    // 2. Anonymisation par owner
    const anonReq = new NextRequest('http://localhost:3000/api/admin/privacy/customer', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `JWT ${ownerToken}`,
        Origin: 'http://localhost:3000',
      },
      body: JSON.stringify({ action: 'anonymize', phone, email }),
    })
    const anonRes = await postPrivacy(anonReq)
    expect(anonRes.status).toBe(200)

    const [updatedOrder] = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.id, orderId))
    expect(updatedOrder?.buyerName).toBe('Client anonymisé')
    expect(updatedOrder?.buyerEmail).toBeNull()
    expect(updatedOrder?.recipientPhoneE164).toBe('+221000000000')
    expect(updatedOrder?.deliveryLandmark).toBe('Anonymisé')
    // Montants comptables OHADA préservés intacts
    expect(updatedOrder?.totalXof).toBe(7000)
    expect(updatedOrder?.status).toBe('delivered')

    const remainingBis = await db
      .select()
      .from(schema.backInStockRequests)
      .where(eq(schema.backInStockRequests.contact, email))
    expect(remainingBis.length).toBe(0)
  })
})
