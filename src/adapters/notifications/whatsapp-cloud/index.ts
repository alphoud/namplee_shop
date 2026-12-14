import { createHmac, timingSafeEqual } from 'node:crypto'
import type { NotificationChannel, NotificationMessage } from '@/modules/notifications'

const META_GRAPH_BASE = 'https://graph.facebook.com/v21.0'

const TEMPLATE_MAPPING: Record<string, { name: string; params: ReadonlyArray<string> }> = {
  'order.received': {
    name: 'namplee_order_received',
    params: ['buyer_first_name', 'order_number', 'total', 'code'],
  },
  'order.confirmed': {
    name: 'namplee_order_confirmed',
    params: ['order_number'],
  },
  'order.out_for_delivery': {
    name: 'namplee_order_out_for_delivery',
    params: ['order_number', 'courier_first_name', 'courier_phone'],
  },
  'order.delivered': {
    name: 'namplee_order_delivered',
    params: ['order_number'],
  },
  back_in_stock: {
    name: 'namplee_back_in_stock',
    params: ['product_name'],
  },
}

export function verifyWhatsAppWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  appSecret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false
  }
  const receivedHex = signatureHeader.slice('sha256='.length).trim()
  const expectedHex = createHmac('sha256', appSecret).update(rawBody).digest('hex')
  if (receivedHex.length !== expectedHex.length) {
    return false
  }
  try {
    return timingSafeEqual(Buffer.from(receivedHex, 'hex'), Buffer.from(expectedHex, 'hex'))
  } catch {
    return false
  }
}

export class WhatsAppCloudNotificationChannel implements NotificationChannel {
  public readonly channel = 'whatsapp' as const
  public readonly providerName = 'whatsapp_cloud' as const

  constructor(
    private readonly accessToken: string,
    private readonly phoneNumberId: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  public buildTemplatePayload(message: NotificationMessage): Record<string, unknown> {
    const toDigits = message.to.replace(/\D/g, '')
    const mapped = TEMPLATE_MAPPING[message.templateKey]
    const languageCode = message.locale === 'wo' ? 'wo' : 'fr'

    if (!mapped) {
      return {
        messaging_product: 'whatsapp',
        to: toDigits,
        type: 'text',
        text: {
          body: message.body,
        },
      }
    }

    return {
      messaging_product: 'whatsapp',
      to: toDigits,
      type: 'template',
      template: {
        name: mapped.name,
        language: { code: languageCode },
        components: [
          {
            type: 'body',
            parameters: mapped.params.map((key) => ({
              type: 'text',
              text: message.variables[key] ?? '',
            })),
          },
        ],
      },
    }
  }

  public async send(message: NotificationMessage): Promise<{ readonly providerMessageId?: string }> {
    const payload = this.buildTemplatePayload(message)
    const res = await this.fetchFn(
      `${META_GRAPH_BASE}/${encodeURIComponent(this.phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
    )

    if (!res.ok) {
      throw new Error(`WhatsApp Cloud API send failed (HTTP ${res.status})`)
    }

    const data = (await res.json()) as { messages?: Array<{ id?: string }> }
    return {
      providerMessageId: data.messages?.[0]?.id,
    }
  }
}
