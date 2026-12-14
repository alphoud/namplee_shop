import type {
  CreateShipmentInput,
  DeliveryProvider,
  ShipmentStatusUpdate,
} from '@/modules/fulfillment'

const YANGO_CARGO_BASE = 'https://b2b.taxi.yandex.net/b2b/cargo/integration/v2'

function mapYangoStatus(status: string | undefined): ShipmentStatusUpdate['status'] {
  switch (status) {
    case 'new':
    case 'estimating':
    case 'ready_for_approval':
    case 'accepted':
      return 'pending_assignment'
    case 'performer_lookup':
    case 'performer_draft':
    case 'performer_found':
    case 'pickup_arrived':
      return 'assigned'
    case 'ready_for_pickup_confirmation':
    case 'pickuped':
    case 'delivery_arrived':
    case 'ready_for_delivery_confirmation':
      return 'picked_up'
    case 'delivered':
    case 'delivered_finish':
      return 'delivered'
    case 'cancelled':
    case 'cancelled_with_payment':
    case 'cancelled_by_taxi':
      return 'cancelled'
    default:
      return 'failed'
  }
}

/**
 * Adaptateur API Yango Delivery B2B (Phase 4 — activé dès que YANGO_API_KEY est configuré,
 * sinon repli sur ManualDeliveryProvider('yango')).
 */
export class YangoApiDeliveryProvider implements DeliveryProvider {
  public readonly code = 'yango' as const
  public readonly mode = 'api' as const

  constructor(
    private readonly apiKey: string,
    private readonly pickupAddress: string = 'Atelier Namp’lee, Dakar, Sénégal',
    private readonly pickupPhoneE164: string = '+221760210000',
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  public async createShipment(input: CreateShipmentInput): Promise<{
    readonly reference?: string
    readonly trackingUrl?: string
    readonly costXof?: number
  }> {
    const requestId = `namplee-${input.orderId}`
    const res = await this.fetchFn(
      `${YANGO_CARGO_BASE}/claims/create?request_id=${encodeURIComponent(requestId)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Accept-Language': 'fr',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          comment: `Commande Namp'lee ${input.orderNumber}`,
          items: [
            {
              title: `Colis Namp'lee ${input.orderNumber}`,
              quantity: 1,
              cost_value: String(input.cashToCollect.amountXof),
              cost_currency: 'XOF',
              pickup_point: 1,
              dropoff_point: 2,
            },
          ],
          route_points: [
            {
              point_id: 1,
              visit_order: 1,
              type: 'source',
              address: { fullname: this.pickupAddress },
              contact: { name: "Atelier Namp'lee", phone: this.pickupPhoneE164 },
            },
            {
              point_id: 2,
              visit_order: 2,
              type: 'destination',
              address: {
                fullname: `${input.commune}, ${input.neighborhood}, ${input.landmark}, Sénégal`,
              },
              contact: {
                name: input.recipientName,
                phone: input.recipientPhoneE164,
              },
            },
          ],
        }),
      },
    )

    if (!res.ok) {
      throw new Error(`Yango Delivery claim creation failed (HTTP ${res.status})`)
    }

    const data = (await res.json()) as {
      id?: string
      pricing?: { offer?: { price?: string } }
      sharing_url?: string
    }

    const rawPrice = data.pricing?.offer?.price ? Number(data.pricing.offer.price) : undefined
    return {
      reference: data.id,
      trackingUrl: data.sharing_url,
      costXof: rawPrice && Number.isFinite(rawPrice) ? Math.round(rawPrice) : undefined,
    }
  }

  public async getStatus(reference: string): Promise<ShipmentStatusUpdate | null> {
    const res = await this.fetchFn(
      `${YANGO_CARGO_BASE}/claims/info?claim_id=${encodeURIComponent(reference)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
      },
    )
    if (!res.ok) return null

    const data = (await res.json()) as { status?: string; sharing_url?: string }
    return {
      status: mapYangoStatus(data.status),
      trackingUrl: data.sharing_url,
    }
  }

  public async cancel(reference: string): Promise<void> {
    await this.fetchFn(
      `${YANGO_CARGO_BASE}/claims/cancel?claim_id=${encodeURIComponent(reference)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          version: 1,
          cancel_state: 'free',
        }),
      },
    )
  }
}
