import { describe, expect, it } from 'vitest'
import { isUuid, isUuidV7, uuidv7 } from '@/modules/shared'

describe('Id UUIDv7 (RFC 9562)', () => {
  it('génère des UUIDv7 valides et triables chronologiquement', () => {
    const t1 = 1_765_000_000_000
    const ids = [uuidv7(t1), uuidv7(t1), uuidv7(t1 + 1), uuidv7(t1 + 50)]

    for (const id of ids) {
      expect(isUuid(id)).toBe(true)
      expect(isUuidV7(id)).toBe(true)
    }

    const sorted = [...ids].sort()
    expect(ids).toEqual(sorted)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
