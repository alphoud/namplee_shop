import type { Payload } from 'payload'
import type { DeliveryZone, ShippingConfigReader } from '@/modules/fulfillment'
import { Money } from '@/modules/shared'

interface RawZoneDoc {
  id: string
  code: string
  name: string
  communes?: Array<{ name?: string | null }> | null
  fee_xof?: number | null
  free_shipping_threshold_xof?: number | null
  eta_min_hours?: number | null
  eta_max_hours?: number | null
  active: boolean
  position?: number | null
}

function mapZone(doc: RawZoneDoc): DeliveryZone {
  return {
    id: String(doc.id),
    code: doc.code,
    name: doc.name,
    communes: (doc.communes ?? []).map((c) => c.name ?? '').filter(Boolean),
    fee: doc.fee_xof != null ? Money.of(doc.fee_xof) : null,
    freeShippingThreshold:
      doc.free_shipping_threshold_xof != null ? Money.of(doc.free_shipping_threshold_xof) : null,
    etaMinHours: doc.eta_min_hours ?? null,
    etaMaxHours: doc.eta_max_hours ?? null,
    active: Boolean(doc.active),
    position: doc.position ?? 0,
  }
}

export class PayloadShippingConfigReader implements ShippingConfigReader {
  constructor(private readonly getPayloadInstance: () => Promise<Payload>) {}

  public async listActiveZones(): Promise<DeliveryZone[]> {
    const payload = await this.getPayloadInstance()
    const res = await payload.find({
      collection: 'delivery_zones',
      locale: 'fr',
      where: { active: { equals: true } },
      sort: 'position',
      limit: 50,
      overrideAccess: true,
    })

    return (res.docs as unknown as RawZoneDoc[]).map(mapZone)
  }

  public async getZone(id: string): Promise<DeliveryZone | null> {
    const payload = await this.getPayloadInstance()
    try {
      const doc = (await payload.findByID({
        collection: 'delivery_zones',
        id,
        locale: 'fr',
        overrideAccess: true,
      })) as unknown as RawZoneDoc | null
      return doc ? mapZone(doc) : null
    } catch {
      return null
    }
  }

  public async getZoneByCode(code: string): Promise<DeliveryZone | null> {
    const payload = await this.getPayloadInstance()
    const res = await payload.find({
      collection: 'delivery_zones',
      locale: 'fr',
      where: { code: { equals: code } },
      limit: 1,
      overrideAccess: true,
    })
    const doc = res.docs[0] as unknown as RawZoneDoc | undefined
    return doc ? mapZone(doc) : null
  }
}
