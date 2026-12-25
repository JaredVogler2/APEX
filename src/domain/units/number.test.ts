import { describe, expect, it } from 'vitest'
import { numberChars, parseNumber } from './number'

describe('numbers as people type them', () => {
  it.each([
    ['225', 225],
    [' 82.5 ', 82.5],
    ['82,5', 82.5],
    ['2.', 2],
    ['2,', 2],
    ['.5', 0.5],
    [',5', 0.5],
    ['0', 0],
    ['0,125', 0.125],
    ['-2.5', -2.5],
  ])('%j is %d', (text, n) => expect(parseNumber(text)).toBe(n))

  it.each([
    ['1,000', 1000],
    ['12,000', 12_000],
    ['1,234,567', 1_234_567],
    ['1,102.3', 1102.3],
    ['1 000', 1000],
    ['1\u202f000,5', 1000.5],
    ["1'000", 1000],
    ['1.102,3', 1102.3],
  ])('reads the thousands in %j', (text, n) => expect(parseNumber(text)).toBe(n))

  it('is null for anything else, instead of a guess', () => {
    for (const text of ['', ' ', '-', '.', ',', 'abc', '225 lb', '1,2,3', '1.2.3', '1e3', '0x10', 'Infinity', 'NaN', '--5']) expect(parseNumber(text), text).toBeNull()
  })

  it('keeps the separator someone types, so 82,5 can never turn into 825', () => {
    expect(numberChars('82,5', 6)).toBe('82,5')
    expect(parseNumber(numberChars('82,5 kg', 6))).toBe(82.5)
    expect(numberChars('15.25 %', 4)).toBe('15.2')
  })
})
