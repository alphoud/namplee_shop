/**
 * Value Object immuable représentant un montant en Francs CFA (XOF).
 * R4 (§0): Tous les montants sont des entiers XOF sans décimales ni float.
 */
export class Money {
  public readonly currency = 'XOF' as const

  private constructor(public readonly amountXof: number) {}

  public static of(amountXof: number): Money {
    if (!Number.isSafeInteger(amountXof)) {
      throw new RangeError(`Montant XOF invalide (entier sûr requis) : ${String(amountXof)}`)
    }
    if (amountXof < 0) {
      throw new RangeError(`Montant XOF négatif interdit : ${amountXof}`)
    }
    return new Money(amountXof)
  }

  public static zero(): Money {
    return new Money(0)
  }

  public add(other: Money): Money {
    return Money.of(this.amountXof + other.amountXof)
  }

  public subtract(other: Money): Money {
    if (other.amountXof > this.amountXof) {
      throw new RangeError(
        `Soustraction impossible : ${this.amountXof} - ${other.amountXof} serait négatif`,
      )
    }
    return Money.of(this.amountXof - other.amountXof)
  }

  public subtractClamped(other: Money): Money {
    return Money.of(Math.max(0, this.amountXof - other.amountXof))
  }

  public multiply(quantity: number): Money {
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      throw new RangeError(`Quantité entière >= 0 requise : ${String(quantity)}`)
    }
    return Money.of(this.amountXof * quantity)
  }

  public equals(other: Money): boolean {
    return this.amountXof === other.amountXof
  }

  public isGreaterThanOrEqual(other: Money): boolean {
    return this.amountXof >= other.amountXof
  }

  public isZero(): boolean {
    return this.amountXof === 0
  }

  /**
   * Formatage conforme §15.4 : séparateur de milliers espace insécable + "F CFA" (ex. "5 000 F CFA").
   */
  public format(locale = 'fr-SN'): string {
    const formattedNumber = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 0,
    })
      .format(this.amountXof)
      .replace(/\u202f|\u00a0/g, ' ')
    return `${formattedNumber} F CFA`
  }

  public toJSON(): number {
    return this.amountXof
  }
}
