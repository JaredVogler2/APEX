import { describe, expect, it } from 'vitest'
import { ID_RE, fnv1a, mulberry32, uuidv7 } from './ids'

describe('uuidv7', () => {
  it('produces RFC 9562 v7 layout', () => {
    const id = uuidv7(Date.UTC(2026, 10, 28))
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(ID_RE.test(id)).toBe(true)
  })
  it('is time ordered and monotonic within a millisecond', () => {
    const t = Date.UTC(2026, 10, 28, 12)
    const ids = Array.from({ length: 50 }, () => uuidv7(t))
    const sorted = [...ids].sort()
    expect(sorted).toEqual(ids)
    expect(new Set(ids).size).toBe(50)
    expect(uuidv7(t + 1) > ids[ids.length - 1]!).toBe(true)
  })
})

describe('deterministic helpers', () => {
  it('mulberry32 is reproducible', () => {
    const a = mulberry32(42)
    const b = mulberry32(42)
    expect([a(), a(), a()]).toEqual([b(), b(), b()])
  })
  it('fnv1a is stable', () => {
    expect(fnv1a('bench-press')).toBe(fnv1a('bench-press'))
    expect(fnv1a('a')).not.toBe(fnv1a('b'))
  })
})
