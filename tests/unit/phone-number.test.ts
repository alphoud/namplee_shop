import { describe, expect, it } from 'vitest'
import {
  maskEmail,
  maskPhone,
  parseBuyerPhone,
  parseSenegalRecipientPhone,
} from '@/modules/shared'

describe('PhoneNumber (BR-CMD-02 & masquage PII §12.3)', () => {
  it('accepte les numéros sénégalais et internationaux (diaspora) pour les acheteurs', () => {
    const sn = parseBuyerPhone('77 123 45 67')
    expect(sn.ok).toBe(true)
    if (sn.ok) {
      expect(sn.value.e164).toBe('+221771234567')
      expect(sn.value.countryCode).toBe('SN')
    }

    const fr = parseBuyerPhone('+33 6 12 34 56 78')
    expect(fr.ok).toBe(true)
    if (fr.ok) {
      expect(fr.value.e164).toBe('+33612345678')
      expect(fr.value.countryCode).toBe('FR')
    }

    const us = parseBuyerPhone('+1 415 555 2671')
    expect(us.ok).toBe(true)
    if (us.ok) {
      expect(us.value.countryCode).toBe('US')
    }
  })

  it('impose un numéro sénégalais (+221) pour le destinataire', () => {
    const valid = parseSenegalRecipientPhone('+221 78 192 71 71')
    expect(valid.ok).toBe(true)
    if (valid.ok) {
      expect(valid.value.e164).toBe('+221781927171')
    }

    const french = parseSenegalRecipientPhone('+33 6 12 34 56 78')
    expect(french.ok).toBe(false)
    if (!french.ok) {
      expect(french.error.code).toBe('VALIDATION_ERROR')
    }

    const garbage = parseSenegalRecipientPhone('12345')
    expect(garbage.ok).toBe(false)
  })

  it('masque les numéros et emails pour les logs sans PII', () => {
    expect(maskPhone('+221771234512')).toBe('+221 77 *** ** 12')
    expect(maskPhone('+33612345678')).toBe('+336 *** 78')
    expect(maskEmail('Awa.Diop@example.com')).toBe('a***@example.com')
  })
})
