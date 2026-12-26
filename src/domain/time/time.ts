/**
 * Time helpers. Instants are epoch milliseconds (UTC). Calendar placement uses the IANA time zone
 * captured at the event and the derived local date, so DST changes and travel never move a
 * workout to another day after the fact.
 */
export type EpochMs = number
/** Calendar date `YYYY-MM-DD`. */
export type LocalDate = string

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function currentTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

const dtfCache = new Map<string, Intl.DateTimeFormat>()
function dtf(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    dtfCache.set(tz, f)
  }
  return f
}

/** Local calendar date of an instant in a time zone. Falls back to UTC for invalid zones. */
export function localDateOf(ms: EpochMs, tz: string): LocalDate {
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = dtf(tz).formatToParts(new Date(ms))
  } catch {
    parts = dtf('UTC').formatToParts(new Date(ms))
  }
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function isLocalDate(s: string): s is LocalDate {
  if (!DATE_RE.test(s)) return false
  const [y, m, d] = s.split('-').map(Number) as [number, number, number]
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

/** Days since 1970-01-01 for a local date (calendar arithmetic, tz-free). */
export function dayNumber(date: LocalDate): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

export function fromDayNumber(n: number): LocalDate {
  return new Date(n * 86_400_000).toISOString().slice(0, 10)
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return fromDayNumber(dayNumber(date) + days)
}

export function daysBetween(a: LocalDate, b: LocalDate): number {
  return dayNumber(b) - dayNumber(a)
}

/** ISO-8601 week key `YYYY-Www` for a local date. */
export function isoWeekKey(date: LocalDate): string {
  const n = dayNumber(date)
  const dow = (((n + 3) % 7) + 7) % 7 // 1970-01-01 was a Thursday → Monday = 0
  const thursday = n - dow + 3
  const thursdayDate = fromDayNumber(thursday)
  const year = Number(thursdayDate.slice(0, 4))
  const jan1 = dayNumber(`${year}-01-01`)
  const week = Math.floor((thursday - jan1) / 7) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}

/** Monday of the ISO week containing `date`. */
export function weekStart(date: LocalDate): LocalDate {
  const n = dayNumber(date)
  const dow = (((n + 3) % 7) + 7) % 7
  return fromDayNumber(n - dow)
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(date: LocalDate): number {
  const n = dayNumber(date)
  return (((n + 3) % 7) + 7) % 7
}

export function formatDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) return '—'
  const s = Math.round(totalSec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  return `${m}:${String(r).padStart(2, '0')}`
}

/** "1 minute 5 seconds": for a screen reader, where "1:05" may be read as a time of day. */
export function spokenDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec))
  const part = (n: number, unit: string) => (n ? [`${n} ${unit}${n === 1 ? '' : 's'}`] : [])
  return [...part(Math.floor(s / 60), 'minute'), ...part(s % 60, 'second')].join(' ') || '0 seconds'
}

export function formatMinutes(totalSec: number): string {
  const m = Math.round(totalSec / 60)
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h ${m % 60} min`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export function formatLocalDate(date: LocalDate, opts: { withYear?: boolean; withWeekday?: boolean } = {}): string {
  if (!isLocalDate(date)) return date
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const text = opts.withYear ? `${MONTHS[m - 1]} ${d}, ${y}` : `${MONTHS[m - 1]} ${d}`
  return opts.withWeekday ? `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${text}` : text
}

/** Month and year, for dates that aren't exact to the day: "Aug 2027". */
export const formatMonth = (date: LocalDate): string => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`

export interface Clock {
  now(): EpochMs
  timeZone(): string
}

export const systemClock: Clock = {
  now: () => Date.now(),
  timeZone: currentTimeZone,
}

export function stamp(clock: Clock = systemClock): {
  at: EpochMs
  tz: string
  localDate: LocalDate
} {
  const at = clock.now()
  const tz = clock.timeZone()
  return { at, tz, localDate: localDateOf(at, tz) }
}
