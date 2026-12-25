import { describe, expect, it } from 'vitest'
import {
  addDays,
  dayNumber,
  daysBetween,
  formatDuration,
  spokenDuration,
  formatLocalDate,
  isLocalDate,
  isoWeekKey,
  localDateOf,
  weekStart,
  weekdayIndex,
} from './time'

describe('local dates', () => {
  it('derives the calendar date in the event time zone', () => {
    // 2026-03-08T07:30Z is 01:30 CST in Chicago, the night DST starts (02:00 → 03:00 local).
    const ms = Date.UTC(2026, 2, 8, 7, 30)
    expect(localDateOf(ms, 'America/Chicago')).toBe('2026-03-08')
    // Same instant in Tokyo is already the 8th afternoon; in Honolulu it is still the 7th.
    expect(localDateOf(ms, 'Asia/Tokyo')).toBe('2026-03-08')
    expect(localDateOf(ms, 'Pacific/Honolulu')).toBe('2026-03-07')
  })

  it('handles a late-evening workout across the DST fall-back boundary', () => {
    // 2026-11-01 is US fall-back. 23:30 CST on Nov 1 = 05:30Z Nov 2.
    expect(localDateOf(Date.UTC(2026, 10, 2, 5, 30), 'America/Chicago')).toBe('2026-11-01')
  })

  it('falls back to UTC for an invalid zone instead of throwing', () => {
    expect(localDateOf(Date.UTC(2026, 0, 1, 12), 'Not/AZone')).toBe('2026-01-01')
  })

  it('validates and does calendar arithmetic', () => {
    expect(isLocalDate('2026-02-29')).toBe(false)
    expect(isLocalDate('2028-02-29')).toBe(true)
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(daysBetween('2026-03-01', '2026-03-31')).toBe(30)
    expect(dayNumber('1970-01-02')).toBe(1)
  })

  it('computes ISO weeks (golden values)', () => {
    expect(isoWeekKey('2026-01-01')).toBe('2026-W01') // Thursday
    expect(isoWeekKey('2027-01-01')).toBe('2026-W53') // Friday belongs to 2026-W53
    expect(isoWeekKey('2024-12-30')).toBe('2025-W01') // Monday of 2025-W01
    expect(weekStart('2026-11-28')).toBe('2026-11-23') // Saturday → Monday
    expect(weekdayIndex('2026-11-23')).toBe(0)
    expect(weekdayIndex('2026-11-29')).toBe(6)
  })

  it('formats durations and dates', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(185)).toBe('3:05')
    expect(spokenDuration(185)).toBe('3 minutes 5 seconds')
    expect(spokenDuration(60)).toBe('1 minute')
    expect(spokenDuration(1)).toBe('1 second')
    expect(spokenDuration(-3)).toBe('0 seconds')
    expect(formatDuration(3725)).toBe('1:02:05')
    expect(formatDuration(-1)).toBe('—')
    expect(formatLocalDate('2026-11-28')).toBe('Nov 28')
    expect(formatLocalDate('2026-11-28', { withYear: true })).toBe('Nov 28, 2026')
  })
})
