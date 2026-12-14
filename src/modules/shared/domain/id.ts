const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const UUID_V7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

let lastTimestampMs = 0
let sequenceCounter = 0

/**
 * Génère un identifiant UUIDv7 conforme RFC 9562 (monotone et triable chronologiquement).
 */
export function uuidv7(nowMs: number = Date.now()): string {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) {
    throw new RangeError(`Timestamp UUIDv7 invalide : ${String(nowMs)}`)
  }

  let ts = nowMs
  if (ts === lastTimestampMs) {
    sequenceCounter = (sequenceCounter + 1) & 0x0fff
    if (sequenceCounter === 0) {
      ts += 1
      lastTimestampMs = ts
    }
  } else {
    lastTimestampMs = ts
    const randSeq = new Uint8Array(2)
    globalThis.crypto.getRandomValues(randSeq)
    // Garde le bit haut à 0 pour limiter les débordements de compteur dans la même ms
    sequenceCounter = (((randSeq[0] ?? 0) & 0x07) << 8) | (randSeq[1] ?? 0)
  }

  const bytes = new Uint8Array(16)
  globalThis.crypto.getRandomValues(bytes)

  // 48-bit big-endian Unix epoch timestamp in milliseconds
  bytes[0] = Math.floor(ts / 0x10000000000) & 0xff
  bytes[1] = Math.floor(ts / 0x100000000) & 0xff
  bytes[2] = Math.floor(ts / 0x1000000) & 0xff
  bytes[3] = Math.floor(ts / 0x10000) & 0xff
  bytes[4] = Math.floor(ts / 0x100) & 0xff
  bytes[5] = ts & 0xff

  // Version 7 (0111) + 12-bit monotonic sequence
  bytes[6] = 0x70 | ((sequenceCounter >> 8) & 0x0f)
  bytes[7] = sequenceCounter & 0xff

  // Variant RFC 4122 / 9562 (10xxxxxx)
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value)
}

export function isUuidV7(value: string): boolean {
  return UUID_V7_REGEX.test(value)
}

export interface IdGenerator {
  uuidv7(): string
}

export class DefaultIdGenerator implements IdGenerator {
  public uuidv7(): string {
    return uuidv7()
  }
}
