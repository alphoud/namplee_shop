import { describe, expect, it } from 'vitest'
import {
  buildSyntheticEmail,
  isSyntheticEmail,
  mergeCartLines,
  toPublicEmail,
  validateCustomerPassword,
} from '@/modules/accounts'

describe('Phase 2 — Comptes clientes : mot de passe, email synthétique et fusion de paniers', () => {
  describe('validateCustomerPassword', () => {
    it('refuse un mot de passe de moins de 10 caractères', () => {
      const res = validateCustomerPassword('Court123!')
      expect(res.ok).toBe(false)
      if (!res.ok) {
        expect(res.error.code).toBe('VALIDATION_ERROR')
      }
    })

    it('refuse les mots de passe faibles ou notoirement compromis', () => {
      for (const weak of ['1234567890', 'motdepasse123', 'Namplee1234', 'aaaaaaaaaa']) {
        const res = validateCustomerPassword(weak)
        expect(res.ok).toBe(false)
      }
    })

    it('accepte une phrase secrète robuste ≥ 10 caractères', () => {
      const res = validateCustomerPassword('Karite-Dakar-2026!Teranga')
      expect(res.ok).toBe(true)
    })
  })

  describe('Email synthétique pour inscription téléphone seul', () => {
    it('construit, détecte et masque correctement un email synthétique', () => {
      const synthetic = buildSyntheticEmail('+221771234567')
      expect(synthetic).toBe('phone_221771234567@noemail.namplee.invalid')
      expect(isSyntheticEmail(synthetic)).toBe(true)
      expect(toPublicEmail(synthetic)).toBeNull()
      expect(isSyntheticEmail('awa@example.com')).toBe(false)
      expect(toPublicEmail('awa@example.com')).toBe('awa@example.com')
      expect(toPublicEmail(null)).toBeNull()
    })
  })

  describe('mergeCartLines', () => {
    it('additionne les quantités des variantes communes et plafonne à maxQtyPerLine', () => {
      const merged = mergeCartLines(
        [
          { variantId: 'v1', quantity: 6, addedVia: 'ui' },
          { variantId: 'v2', quantity: 2, addedVia: 'assistant' },
        ],
        [
          { variantId: 'v1', quantity: 7, addedVia: 'ui' },
          { variantId: 'v3', quantity: 3, addedVia: 'ui' },
        ],
        10,
      )

      expect(merged).toEqual([
        { variantId: 'v1', quantity: 10, addedVia: 'ui' },
        { variantId: 'v2', quantity: 2, addedVia: 'assistant' },
        { variantId: 'v3', quantity: 3, addedVia: 'ui' },
      ])
    })

    it('gère un panier client ou invité vide sans perdre de lignes', () => {
      expect(
        mergeCartLines([], [{ variantId: 'v1', quantity: 2, addedVia: 'ui' }], 10),
      ).toEqual([{ variantId: 'v1', quantity: 2, addedVia: 'ui' }])

      expect(
        mergeCartLines([{ variantId: 'v2', quantity: 1, addedVia: 'ui' }], [], 10),
      ).toEqual([{ variantId: 'v2', quantity: 1, addedVia: 'ui' }])
    })
  })
})
