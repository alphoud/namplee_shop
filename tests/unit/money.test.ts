import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { Money } from '@/modules/shared'

describe('Money (XOF entier — R4)', () => {
  it('crée un montant entier XOF valide et le formate selon fr-SN', () => {
    expect(Money.of(5000).amountXof).toBe(5000)
    expect(Money.of(5000).currency).toBe('XOF')
    expect(Money.of(5000).format()).toBe('5 000 F CFA')
    expect(Money.of(10000).format()).toBe('10 000 F CFA')
    expect(Money.zero().isZero()).toBe(true)
  })

  it('rejette les flottants, négatifs, NaN et Infinity', () => {
    expect(() => Money.of(10.5)).toThrow(RangeError)
    expect(() => Money.of(-1)).toThrow(RangeError)
    expect(() => Money.of(Number.NaN)).toThrow(RangeError)
    expect(() => Money.of(Number.POSITIVE_INFINITY)).toThrow(RangeError)
  })

  it('rejette les soustractions négatives et quantités non entières', () => {
    expect(() => Money.of(1000).subtract(Money.of(2000))).toThrow(RangeError)
    expect(() => Money.of(5000).multiply(1.5)).toThrow(RangeError)
    expect(() => Money.of(5000).multiply(-2)).toThrow(RangeError)
    expect(Money.of(1000).subtractClamped(Money.of(2000)).amountXof).toBe(0)
  })

  it('respecte les propriétés arithmétiques entières (fast-check)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 100 }),
        (a, b, qty) => {
          const ma = Money.of(a)
          const mb = Money.of(b)
          expect(ma.add(mb).amountXof).toBe(a + b)
          expect(ma.add(mb).subtract(mb).equals(ma)).toBe(true)
          expect(ma.multiply(qty).amountXof).toBe(a * qty)
        },
      ),
    )
  })
})
