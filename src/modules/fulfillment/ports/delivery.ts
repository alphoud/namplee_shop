import type { Money } from '@/modules/shared'

export interface DeliveryZone {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly communes: ReadonlyArray<string>
  readonly fee: Money | null
  readonly freeShippingThreshold: Money | null
  readonly etaMinHours: number | null
  readonly etaMaxHours: number | null
  readonly active: boolean
  readonly position: number
}

export interface ShippingConfigReader {
  listActiveZones(): Promise<DeliveryZone[]>
  getZone(id: string): Promise<DeliveryZone | null>
  getZoneByCode(code: string): Promise<DeliveryZone | null>
}

export interface CreateShipmentInput {
  readonly orderId: string
  readonly orderNumber: string
  readonly recipientName: string
  readonly recipientPhoneE164: string
  readonly commune: string
  readonly neighborhood: string
  readonly landmark: string
  readonly cashToCollect: Money
}

export interface ShipmentStatusUpdate {
  readonly status: 'pending_assignment' | 'assigned' | 'picked_up' | 'delivered' | 'failed' | 'cancelled'
  readonly trackingUrl?: string
  readonly note?: string
}

export interface DeliveryProvider {
  readonly code: string
  readonly mode: 'manual' | 'api'
  createShipment(input: CreateShipmentInput): Promise<{
    readonly reference?: string
    readonly trackingUrl?: string
    readonly costXof?: number
  }>
  getStatus(reference: string): Promise<ShipmentStatusUpdate | null>
  cancel(reference: string): Promise<void>
}
