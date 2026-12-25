import { describe, expect, it } from 'vitest'
import { parsePlates, parseSizes } from './entry'

describe('equipment typed as a list', () => {
  it('reads plates with either decimal sign, with or without spaces', () => {
    const plates = [{ weight: 25, pairs: 2 }, { weight: 1.25, pairs: 1 }]
    expect(parsePlates('25x2, 1.25x1')).toEqual(plates)
    expect(parsePlates('25x2, 1,25x1')).toEqual(plates)
    expect(parsePlates('25 x 2;1,25×1')).toEqual(plates)
    expect(parsePlates('45x4,25x2')).toEqual([{ weight: 45, pairs: 4 }, { weight: 25, pairs: 2 }])
    expect(parsePlates('')).toEqual([])
  })

  it('refuses a plate list it can’t read in full', () => {
    expect(parsePlates('45x4, 25')).toBeNull()
    expect(parsePlates('45x4 and 25x2')).toBeNull()
  })

  it('reads dumbbell sizes, lightest first, each once', () => {
    expect(parseSizes('10, 5, 12.5, 10')).toEqual([5, 10, 12.5])
    expect(parseSizes('5,10,15,20')).toEqual([5, 10, 15, 20])
    expect(parseSizes('10 12,5 15')).toEqual([10, 12.5, 15])
    expect(parseSizes('10; 12,5; 15')).toEqual([10, 12.5, 15])
    expect(parseSizes('10, 12,5, 15')).toEqual([10, 12.5, 15])
    expect(parseSizes('')).toEqual([])
  })

  it('refuses sizes that aren’t numbers instead of leaving them out', () => {
    expect(parseSizes('10, twelve')).toBeNull()
    expect(parseSizes('10, 0')).toBeNull()
  })
})
