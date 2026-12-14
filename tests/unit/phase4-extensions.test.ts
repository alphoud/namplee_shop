import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { YangoApiDeliveryProvider } from '@/adapters/delivery/yango'
import {
  verifyWhatsAppWebhookSignature,
  WhatsAppCloudNotificationChannel,
} from '@/adapters/notifications/whatsapp-cloud'
import {
  computePaydunyaMasterHash,
  PaydunyaPaymentProvider,
} from '@/adapters/payments/paydunya'
import {
  computeWaveSignatureHeader,
  WavePaymentProvider,
} from '@/adapters/payments/wave'
import woMessages from '@/i18n/wo.json'
import { getDefaultTemplate, renderMessageTemplate } from '@/modules/notifications'
import { Money } from '@/modules/shared'

describe('Phase 4 — Paiements API (Wave, PayDunya), WhatsApp Cloud, Yango & Wolof', () => {
  describe('WavePaymentProvider', () => {
    const secret = 'wave_whsec_test_secret_123456'

    it('valide une signature Wave-Signature HMAC-SHA256 valide et rejette une signature falsifiée ou expirée', async () => {
      const nowSec = 1_765_000_000
      const provider = new WavePaymentProvider('wave_key', secret, fetch, () => nowSec)
      const rawBody = JSON.stringify({
        id: 'evt_wave_1',
        type: 'checkout.session.completed',
        data: { id: 'cos_123', amount: '6000', payment_status: 'succeeded' },
      })

      const validSig = computeWaveSignatureHeader(rawBody, secret, nowSec - 10)
      const parsed = await provider.parseWebhook({
        headers: { 'wave-signature': validSig },
        rawBody,
      })
      expect(parsed.providerEventId).toBe('evt_wave_1')
      expect(parsed.providerReference).toBe('cos_123')
      expect(parsed.status).toBe('succeeded')
      expect(parsed.amountXof).toBe(6000)

      // Signature falsifiée
      await expect(
        provider.parseWebhook({
          headers: { 'wave-signature': `t=${nowSec},v1=${'0'.repeat(64)}` },
          rawBody,
        }),
      ).rejects.toThrow()

      // Protection anti-rejeu (> 300 s)
      const expiredSig = computeWaveSignatureHeader(rawBody, secret, nowSec - 600)
      await expect(
        provider.parseWebhook({
          headers: { 'wave-signature': expiredSig },
          rawBody,
        }),
      ).rejects.toThrow(/expiré/i)
    })
  })

  describe('PaydunyaPaymentProvider', () => {
    it('vérifie le hash SHA-512 de la clé maître sur les webhooks IPN', async () => {
      const masterKey = 'pd_master_test_999'
      const provider = new PaydunyaPaymentProvider({
        masterKey,
        privateKey: 'pd_priv',
        token: 'pd_tok',
      })
      const rawBody = JSON.stringify({
        data: {
          hash: computePaydunyaMasterHash(masterKey),
          status: 'completed',
          invoice: { token: 'inv_abc', total_amount: 11000 },
        },
      })

      const verified = await provider.parseWebhook({ headers: {}, rawBody })
      expect(verified.providerReference).toBe('inv_abc')
      expect(verified.status).toBe('succeeded')
      expect(verified.amountXof).toBe(11000)

      await expect(
        provider.parseWebhook({
          headers: {},
          rawBody: JSON.stringify({
            data: { hash: 'invalid', status: 'completed', invoice: { token: 'inv_abc' } },
          }),
        }),
      ).rejects.toThrow()
    })
  })

  describe('WhatsAppCloudNotificationChannel', () => {
    it('construit le payload template approuvé et vérifie X-Hub-Signature-256', async () => {
      const capturedBodies: Array<Record<string, unknown>> = []
      const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
        return new Response(JSON.stringify({ messages: [{ id: 'wamid.test123' }] }), {
          status: 200,
        })
      }) as typeof fetch

      const channel = new WhatsAppCloudNotificationChannel('wa_token', '123456789', mockFetch)
      const sent = await channel.send({
        templateKey: 'order.received',
        locale: 'fr',
        to: '+221 77 123 45 67',
        body: 'fallback',
        variables: {
          buyer_first_name: 'Awa',
          order_number: 'NMP-2026-000010',
          total: '6 000 F CFA',
          code: '4821',
        },
      })

      expect(sent.providerMessageId).toBe('wamid.test123')
      expect(capturedBodies[0]?.to).toBe('221771234567')
      expect(capturedBodies[0]?.type).toBe('template')

      const appSecret = 'meta_app_secret_test'
      const body = '{"object":"whatsapp_business_account"}'
      const sig = `sha256=${createHmac('sha256', appSecret).update(body).digest('hex')}`
      expect(verifyWhatsAppWebhookSignature(body, sig, appSecret)).toBe(true)
      expect(verifyWhatsAppWebhookSignature(body, 'sha256=deadbeef', appSecret)).toBe(false)
    })
  })

  describe('YangoApiDeliveryProvider', () => {
    it('crée une course et mappe le statut Yango vers le domaine fulfillment', async () => {
      const mockFetch = (async (url: string | URL | Request) => {
        const u = String(url)
        if (u.includes('claims/create')) {
          return new Response(
            JSON.stringify({
              id: 'yango_claim_77',
              sharing_url: 'https://yango.example/track/77',
              pricing: { offer: { price: '1500' } },
            }),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({ status: 'pickuped', sharing_url: 'https://yango.example/track/77' }),
          { status: 200 },
        )
      }) as typeof fetch

      const yango = new YangoApiDeliveryProvider('yango_key', 'Dakar', '+221760210000', mockFetch)
      const created = await yango.createShipment({
        orderId: 'ord-1',
        orderNumber: 'NMP-2026-000001',
        recipientName: 'Tata Awa',
        recipientPhoneE164: '+221771234567',
        commune: 'Plateau',
        neighborhood: 'Plateau',
        landmark: 'Face pharmacie',
        cashToCollect: Money.of(6000),
      })
      expect(created.reference).toBe('yango_claim_77')
      expect(created.costXof).toBe(1500)

      const status = await yango.getStatus('yango_claim_77')
      expect(status?.status).toBe('picked_up')
    })
  })

  describe('Wolof i18n & modèles de notifications', () => {
    it('fournit les traductions wo.json et les templates wolof validés', () => {
      expect(woMessages.nav.shop).toBe('Butik')
      expect(woMessages.home.heroWolof).toBe('Dalal ak jàmm')

      const tpl = getDefaultTemplate('order.confirmed', 'wo')
      expect(tpl).toBeDefined()
      const rendered = renderMessageTemplate(tpl!.body, { order_number: 'NMP-2026-000001' })
      expect(rendered).toContain('NMP-2026-000001')
      expect(rendered).toContain('ndank ndank')
    })
  })
})
