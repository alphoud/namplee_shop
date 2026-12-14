import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min'
import { domainError, type DomainError } from './errors'
import { err, ok, type Result } from './result'

export interface ParsedPhoneNumber {
  readonly e164: string
  readonly countryCode: string
}

/**
 * Valide et normalise un numéro acheteur (Sénégal par défaut ou international pour la diaspora).
 * BR-CMD-02 (§2.4).
 */
export function parseBuyerPhone(
  input: string,
  defaultCountry: CountryCode = 'SN',
): Result<ParsedPhoneNumber, DomainError> {
  const cleaned = input.trim()
  if (!cleaned) {
    return err(domainError('VALIDATION_ERROR', 'Le numéro de téléphone est obligatoire.'))
  }

  const parsed = parsePhoneNumberFromString(cleaned, defaultCountry)
  if (!parsed || !parsed.isValid()) {
    return err(
      domainError('VALIDATION_ERROR', 'Le numéro de téléphone saisi est invalide.', {
        field: 'phone',
      }),
    )
  }

  return ok({
    e164: parsed.number,
    countryCode: parsed.country ?? defaultCountry,
  })
}

/**
 * Valide et normalise un numéro destinataire : strictement sénégalais (+221).
 * BR-CMD-02 (§2.4).
 */
export function parseSenegalRecipientPhone(input: string): Result<ParsedPhoneNumber, DomainError> {
  const cleaned = input.trim()
  if (!cleaned) {
    return err(
      domainError('VALIDATION_ERROR', 'Le numéro de téléphone du destinataire est obligatoire.'),
    )
  }

  const parsed = parsePhoneNumberFromString(cleaned, 'SN')
  if (!parsed || !parsed.isValid() || parsed.country !== 'SN' || !parsed.number.startsWith('+221')) {
    return err(
      domainError(
        'VALIDATION_ERROR',
        'Le numéro du destinataire doit être un numéro sénégalais valide (+221).',
        { field: 'recipient_phone' },
      ),
    )
  }

  return ok({
    e164: parsed.number,
    countryCode: 'SN',
  })
}

/**
 * Masque un numéro E.164 pour les logs structurés (§12.3) : ex. "+221 77 *** ** 12".
 */
export function maskPhone(e164: string): string {
  const trimmed = e164.trim()
  if (trimmed.startsWith('+221') && trimmed.length === 13) {
    const prefix = trimmed.slice(4, 6)
    const last2 = trimmed.slice(-2)
    return `+221 ${prefix} *** ** ${last2}`
  }
  if (trimmed.length <= 6) {
    return '***'
  }
  const head = trimmed.slice(0, 4)
  const tail = trimmed.slice(-2)
  return `${head} *** ${tail}`
}

/**
 * Masque une adresse email pour les logs structurés (§12.3).
 */
export function maskEmail(email: string): string {
  const trimmed = email.trim().toLowerCase()
  const atIndex = trimmed.indexOf('@')
  if (atIndex <= 1) {
    return '***'
  }
  const local = trimmed.slice(0, atIndex)
  const domain = trimmed.slice(atIndex + 1)
  return `${local[0]}***@${domain}`
}
