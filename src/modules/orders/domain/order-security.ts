import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'

export interface ConfirmationCredentials {
  readonly rawToken: string
  readonly tokenHash: string
  readonly rawCode: string
  readonly codeHash: string
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

export function hashIp(ip: string, salt: string): string {
  return sha256Hex(`${salt}:${ip.trim()}`)
}

export function generateConfirmationCredentials(): ConfirmationCredentials {
  const rawToken = randomBytes(32).toString('base64url')
  const rawCode = String(randomInt(1000, 10000))
  return {
    rawToken,
    tokenHash: sha256Hex(rawToken),
    rawCode,
    codeHash: sha256Hex(rawCode),
  }
}

export function verifyHashConstantTime(rawValue: string, expectedHexHash: string | null): boolean {
  if (!expectedHexHash || !rawValue) return false
  const actual = Buffer.from(sha256Hex(rawValue), 'utf8')
  const expected = Buffer.from(expectedHexHash, 'utf8')
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}

export function computeOrderRequestFingerprint(payload: {
  readonly lines: ReadonlyArray<{ readonly variantId: string; readonly quantity: number }>
  readonly buyerPhoneE164: string
  readonly recipientPhoneE164: string
  readonly deliveryZoneId: string
  readonly deliveryCommune: string
  readonly payer: string
  readonly paymentMethod: string
  readonly paymentTiming: string
  readonly expectedTotalXof: number
  readonly expectedQuoteHash: string
}): string {
  const sortedLines = [...payload.lines]
    .sort((a, b) => a.variantId.localeCompare(b.variantId))
    .map((l) => ({ v: l.variantId, q: l.quantity }))

  return sha256Hex(
    JSON.stringify({
      lines: sortedLines,
      buyer: payload.buyerPhoneE164,
      recipient: payload.recipientPhoneE164,
      zone: payload.deliveryZoneId,
      commune: payload.deliveryCommune.trim().toLowerCase(),
      payer: payload.payer,
      method: payload.paymentMethod,
      timing: payload.paymentTiming,
      total: payload.expectedTotalXof,
      quoteHash: payload.expectedQuoteHash,
    }),
  )
}

export function buildWhatsAppConfirmationUrl(
  shopWhatsappE164: string,
  orderNumber: string,
  rawCode: string,
): string {
  const digits = shopWhatsappE164.replace(/\D/g, '')
  const text = `Bonjour Namp'lee, je confirme ma commande ${orderNumber} (code ${rawCode})`
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}
