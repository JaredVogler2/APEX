import { describe, expect, it } from 'vitest'
import { formatLoggedSet } from './formatLoggedSet'

const set = {
  loadConvention: 'total',
  loadKg: 20,
  assistanceKg: null,
  entered: null,
  bandLabel: null,
  setType: 'working',
  durationSec: null,
  reps: 8,
} as const

describe('exercise history labels', () => {
  it('shows per-hand load and elapsed time together for a carry', () => {
    expect(
      formatLoggedSet(
        { ...set, loadConvention: 'per-hand', setType: 'timed', durationSec: 30 },
        'kg',
      ),
    ).toBe('20 kg per hand · 30 s')
  })

  it('uses recorded assistance and selected display units', () => {
    expect(
      formatLoggedSet(
        { ...set, loadConvention: 'assistance', assistanceKg: 20, loadKg: null },
        'lb',
      ),
    ).toBe('44.1 lb assistance × 8')
  })

  it('leaves out a weight that was never entered', () => {
    const blank = { ...set, loadKg: null }
    expect(formatLoggedSet({ ...blank, loadConvention: 'stack', setType: 'timed', durationSec: 35, reps: null }, 'lb')).toBe('35 s')
    expect(formatLoggedSet(blank, 'lb')).toBe('8 reps')
    expect(formatLoggedSet({ ...blank, loadConvention: 'assistance', reps: 1 }, 'lb')).toBe('1 rep')
    expect(formatLoggedSet({ ...blank, loadConvention: 'bodyweight-plus' }, 'lb')).toBe('Body weight × 8')
  })

  it('keeps an unknown hold distinct from a recorded zero', () => {
    expect(formatLoggedSet({ ...set, setType: 'timed', loadConvention: 'none' }, 'kg')).toBe(
      'Time unrecorded',
    )
    expect(formatLoggedSet({ ...set, reps: 0 }, 'kg')).toBe('20 kg × 0')
  })
})
