/**
 * Body-weight import from a file the athlete chooses: a CSV (date + weight, optional unit) or an
 * Apple Health export (`export.xml` body-mass records). Pure and streaming-friendly; every row is
 * validated, ambiguous dates are refused rather than guessed, and duplicates are reported.
 * There is no direct Apple Health connection — the athlete exports the file themselves.
 */
import { dayNumber, isLocalDate, localDateOf, type LocalDate } from '../time/time'
import { parseNumber } from '../units/number'

export interface WeighIn {
  localDate: LocalDate
  /** Epoch ms (from the record's time when present, else noon UTC of the date). */
  at: number
  value: number
  unit: 'lb' | 'kg'
}

export interface ParseResult {
  format: 'csv' | 'apple-health'
  rows: WeighIn[]
  skipped: { line: number; reason: string }[]
}

const LB = 0.45359237
export const kgOf = (w: Pick<WeighIn, 'value' | 'unit'>) =>
  w.unit === 'kg' ? w.value : w.value * LB
const plausible = (w: WeighIn) => kgOf(w) >= 20 && kgOf(w) <= 400

function isoDate(y: number, m: number, d: number): LocalDate | null {
  const s = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return isLocalDate(s) ? s : null
}

/** Dates: ISO (with optional time), YYYY/MM/DD, or D/M/Y only when the day/month order is unambiguous. */
export function parseDateCell(cell: string): { date: LocalDate; at: number } | { error: string } {
  const c = cell.trim().replace(/^"|"$/g, '')
  let m = c.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/)
  if (m) {
    const date = isoDate(+m[1]!, +m[2]!, +m[3]!)
    if (!date) return { error: `Not a real date: ${c}` }
    const at = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, m[4] ? +m[4] : 12, m[5] ? +m[5] : 0)
    return { date, at }
  }
  m = c.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/)
  if (m) {
    const a = +m[1]!
    const b = +m[2]!
    const y = +m[3]!
    if (a > 12 && b <= 12) return wrap(isoDate(y, b, a), c)
    if (b > 12 && a <= 12) return wrap(isoDate(y, a, b), c)
    if (a === b) return wrap(isoDate(y, a, b), c)
    return { error: `Ambiguous date ${c} (day/month order) — use YYYY-MM-DD` }
  }
  return { error: `Unrecognised date: ${c || '(empty)'}` }
}

function wrap(
  date: LocalDate | null,
  raw: string,
): { date: LocalDate; at: number } | { error: string } {
  if (!date) return { error: `Not a real date: ${raw}` }
  const [y, mo, d] = date.split('-').map(Number) as [number, number, number]
  return { date, at: Date.UTC(y, mo - 1, d, 12) }
}

const unitOf = (s: string): 'lb' | 'kg' | null => {
  const t = s.toLowerCase()
  if (/\b(kg|kgs|kilo|kilos|kilograms?)\b/.test(t)) return 'kg'
  if (/\b(lb|lbs|pounds?)\b/.test(t)) return 'lb'
  return null
}

function splitRow(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (const ch of line) {
    if (ch === '"') q = !q
    else if (ch === sep && !q) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((x) => x.trim())
}

export function parseWeightCsv(
  text: string,
  opts: { defaultUnit: 'lb' | 'kg'; today: LocalDate },
): ParseResult {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const first = lines.find((l) => l.trim()) ?? ''
  const sep = [';', '\t', ','].reduce(
    (best, s) => (first.split(s).length > first.split(best).length ? s : best),
    ',',
  )
  const head = splitRow(first, sep).map((h) => h.toLowerCase())
  const hasHeader = head.some((h) => /[a-z]/.test(h) && !/^\d/.test(h))
  let dateCol = hasHeader ? head.findIndex((h) => /date|day|time/.test(h)) : 0
  let weightCol = hasHeader ? head.findIndex((h) => /weight|mass|\bkg\b|\blbs?\b/.test(h)) : 1
  const unitCol = hasHeader ? head.findIndex((h) => /^unit/.test(h)) : -1
  if (dateCol < 0) dateCol = 0
  if (weightCol < 0) weightCol = dateCol === 0 ? 1 : 0
  const headerUnit = hasHeader ? unitOf(head[weightCol] ?? '') : null
  const rows: WeighIn[] = []
  const skipped: ParseResult['skipped'] = []
  const seen = new Set<string>()
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (!line.trim() || (hasHeader && line === first)) continue
    const skip = (reason: string) => skipped.push({ line: i + 1, reason })
    const cells = splitRow(line, sep)
    const d = parseDateCell(cells[dateCol] ?? '')
    if ('error' in d) {
      skip(d.error)
      continue
    }
    const raw = (cells[weightCol] ?? '').replace(/"/g, '')
    const num = parseNumber(raw.replace(/[a-z]/gi, ''))
    if (num === null || num <= 0) {
      skip(`No weight value: ${raw || '(empty)'}`)
      continue
    }
    const unit =
      (unitCol >= 0 ? unitOf(cells[unitCol] ?? '') : null) ??
      unitOf(raw) ??
      headerUnit ??
      opts.defaultUnit
    const w: WeighIn = { localDate: d.date, at: d.at, value: num, unit }
    const key = `${w.localDate}|${kgOf(w).toFixed(2)}`
    if (dayNumber(w.localDate) > dayNumber(opts.today)) skip(`Future date ${w.localDate}`)
    else if (!plausible(w)) skip(`Implausible weight ${num} ${unit}`)
    else if (seen.has(key)) skip('Repeated in the file')
    else {
      seen.add(key)
      rows.push(w)
    }
  }
  return { format: 'csv', rows, skipped }
}

const RECORD = /<Record\b[^>]*\btype="HKQuantityTypeIdentifierBodyMass"[^>]*>/g
const attr = (tag: string, name: string) =>
  tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ?? null

/** Scans Apple Health export text (call it chunk by chunk on whole tags) for body-mass records. */
export function scanAppleHealth(text: string, opts: { tz: string; today: LocalDate }): ParseResult {
  const rows: WeighIn[] = []
  const skipped: ParseResult['skipped'] = []
  let n = 0
  for (const m of text.matchAll(RECORD)) {
    n++
    const tag = m[0]
    const value = Number(attr(tag, 'value'))
    const u = attr(tag, 'unit')
    const unit = u === 'kg' ? 'kg' : u === 'lb' ? 'lb' : null
    const start = attr(tag, 'startDate') ?? ''
    const t = start.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/)
    if (!unit || !Number.isFinite(value) || !t) {
      skipped.push({ line: n, reason: `Unreadable record (${u ?? 'no unit'})` })
      continue
    }
    const offsetMin = (t[7] === '-' ? -1 : 1) * (+t[8]! * 60 + +t[9]!)
    const at = Date.UTC(+t[1]!, +t[2]! - 1, +t[3]!, +t[4]!, +t[5]!, +t[6]!) - offsetMin * 60_000
    const w: WeighIn = { localDate: localDateOf(at, opts.tz), at, value, unit }
    if (dayNumber(w.localDate) > dayNumber(opts.today))
      skipped.push({ line: n, reason: `Future date ${w.localDate}` })
    else if (!plausible(w)) skipped.push({ line: n, reason: `Implausible weight ${value} ${unit}` })
    else rows.push(w)
  }
  return { format: 'apple-health', rows, skipped }
}

/** Splits incoming weigh-ins into new ones and duplicates of what is already logged (same day and weight). */
export function planImport(
  existing: readonly { localDate: LocalDate; kg: number }[],
  incoming: readonly WeighIn[],
): { fresh: WeighIn[]; duplicates: number } {
  const have = new Map<string, number[]>()
  for (const e of existing) have.set(e.localDate, [...(have.get(e.localDate) ?? []), e.kg])
  const fresh: WeighIn[] = []
  let duplicates = 0
  const sorted = [...incoming].sort((a, b) => a.at - b.at)
  for (const w of sorted) {
    const kg = kgOf(w)
    const day = have.get(w.localDate) ?? []
    if (day.some((x) => Math.abs(x - kg) < 0.05)) duplicates++
    else {
      fresh.push(w)
      have.set(w.localDate, [...day, kg])
    }
  }
  return { fresh, duplicates }
}
