import type {
  CreateShipmentInput,
  DeliveryProvider,
  ShipmentStatusUpdate,
} from '@/modules/fulfillment'

export class ManualDeliveryProvider implements DeliveryProvider {
  public readonly mode = 'manual' as const

  constructor(public readonly code: string = 'manual') {}

  public async createShipment(_input: CreateShipmentInput): Promise<{
    readonly reference?: string
    readonly trackingUrl?: string
    readonly costXof?: number
  }> {
    return {}
  }

  public async getStatus(_reference: string): Promise<ShipmentStatusUpdate | null> {
    return null
  }

  public async cancel(_reference: string): Promise<void> {
    // Annulation opérée manuellement par l'équipe atelier
  }
}
