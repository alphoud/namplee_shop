import { domainError, err, ok, type DomainError, type Result } from '@/modules/shared'
import type { DeliveryZone } from '../ports/delivery'

export interface ValidatedZoneSelection {
  readonly zone: DeliveryZone
  readonly normalizedCommune: string
}

/**
 * BR-LIV-01 & BR-LIV-02 (§2.3) :
 * - La zone doit être active avec frais et délais renseignés.
 * - La commune doit appartenir à la liste fermée de la zone.
 */
export function validateZoneSelection(
  zone: DeliveryZone | null,
  commune: string,
): Result<ValidatedZoneSelection, DomainError> {
  if (
    !zone ||
    !zone.active ||
    zone.fee === null ||
    zone.etaMinHours === null ||
    zone.etaMaxHours === null
  ) {
    return err(
      domainError(
        'ZONE_NOT_SERVED',
        "Cette zone n'est pas encore ouverte à la livraison en ligne. Contactez-nous sur WhatsApp.",
      ),
    )
  }

  const trimmed = commune.trim()
  if (!trimmed) {
    return err(domainError('VALIDATION_ERROR', 'Veuillez choisir une commune de livraison.'))
  }

  const normalizeCommune = (value: string) =>
    value
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/œ/g, 'oe')
      .replace(/æ/g, 'ae')

  const normalizedInput = normalizeCommune(trimmed)

  const match = zone.communes.find((c) => normalizeCommune(c) === normalizedInput)

  if (!match) {
    return err(
      domainError(
        'ZONE_NOT_SERVED',
        "Cette commune ne fait pas partie de la zone sélectionnée. Contactez-nous sur WhatsApp.",
        { zoneCode: zone.code, commune: trimmed },
      ),
    )
  }

  return ok({ zone, normalizedCommune: match })
}
