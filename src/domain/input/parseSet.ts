/**
 * Natural-language set entry ("bench 245 for five, one left", "two twenty five x 5 rpe 8",
 * "left 30 for 12", "plank 45 seconds"). Pure and deterministic: it extracts what it is sure of,
 * reports what it assumed and asks about what is missing. It never logs anything itself — the
 * caller shows a preview and the athlete confirms.
 */
import { normalize, scoreMatch } from '../catalog/search'
import type { CatalogExercise } from '../catalog/types'

export type SetTypeWord = 'warmup' | 'working' | 'top' | 'backoff' | 'amrap' | 'drop'

export type ParsedLoad =
  | { kind: 'mass'; value: number; unit: 'lb' | 'kg'; unitStated: boolean }
  | { kind: 'bodyweight'; added: { value: number; unit: 'lb' | 'kg' } | null }
  | { kind: 'same' }

export interface ParsedSet {
  text: string
  /** Exercise named in the text (null when none was named: the current exercise applies). */
  exerciseId: string | null
  load: ParsedLoad | null
  reps: number | null
  durationSec: number | null
  rir: number | null
  rpe: number | null
  side: 'left' | 'right' | null
  setType: SetTypeWord | null
  /** What was assumed (shown in the preview). */
  assumptions: string[]
  /** What must be clarified before logging. */
  issues: string[]
  /** Words that were not understood. */
  leftover: string[]
}

export interface ParseContext {
  unit: 'lb' | 'kg'
  exercises: readonly CatalogExercise[]
  current: CatalogExercise | null
}

const UNITS: Record<string, number> = {
  zero: 0,
  oh: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
}
const TEENS: Record<string, number> = {
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
}
const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fourty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
}
const isNumWord = (w: string) => w in UNITS || w in TEENS || w in TENS || w === 'hundred'

/** Value of a run of number words, including gym shorthand ("two twenty five" = 225). */
function runValue(run: readonly string[]): number | null {
  const words = run.filter((w) => w !== 'and')
  if (!words.length) return null
  if (words.includes('hundred')) {
    const i = words.indexOf('hundred')
    const head = i === 0 ? 1 : runValue(words.slice(0, i))
    const tail = i + 1 < words.length ? runValue(words.slice(i + 1)) : 0
    return head === null || tail === null ? null : head * 100 + tail
  }
  const small = (ws: readonly string[]): number | null => {
    if (ws.length === 1) return UNITS[ws[0]!] ?? TEENS[ws[0]!] ?? TENS[ws[0]!] ?? null
    if (ws.length === 2 && ws[0]! in TENS && ws[1]! in UNITS && ws[1] !== 'oh' && ws[1] !== 'zero')
      return TENS[ws[0]!]! + UNITS[ws[1]!]!
    return null
  }
  const whole = small(words)
  if (whole !== null) return whole
  // Gym shorthand: a leading digit word, then the last two digits ("three fifteen", "four oh five").
  const lead = words[0]!
  if (lead in UNITS && lead !== 'oh' && lead !== 'zero') {
    const rest = words.slice(1)
    if (rest[0] === 'oh' && rest.length === 2 && rest[1]! in UNITS)
      return UNITS[lead]! * 100 + UNITS[rest[1]!]!
    const r = small(rest)
    if (r !== null && r >= 10) return UNITS[lead]! * 100 + r
  }
  return null
}

/**
 * Lowercase, split "×"/"x" between numbers, turn number words into digits. A comma separates ("245,
 * two left") except inside "1,000" and where it is a decimal comma: before a unit, "x", "for" or the
 * last number ("82,5 kg x 5", "82,5 5").
 */
function tokenize(text: string): string[] {
  const t = text
    .toLowerCase()
    .replace(/[×*]/g, ' x ')
    .replace(/(?<![\d,.])([1-9]\d{0,2}),(\d{3})(?![\d,])/g, '$1$2')
    .replace(/(?<![\d,.])(\d+),(\d{1,2})(?=\s*(?:kgs?|kilos?|kilograms?|lbs?|pounds?|x|for|times|at|@)(?![a-z])|\s+\d+\s*$)/g, '$1.$2')
    .replace(/(\d)\s*x\s*(\d)/g, '$1 x $2')
    .replace(/(\d)(kg|kgs|lb|lbs|s|sec|secs|min)\b/g, '$1 $2')
    .replace(/@/g, ' at ')
    .replace(/[,;!?]/g, ' | ')
    .replace(/(\d)\.(?!\d)/g, '$1')
    .replace(/[^a-z0-9.\s-]/g, ' ')
    .replace(/-/g, ' ')
  const raw = t.split(/\s+/).filter(Boolean)
  const out: string[] = []
  for (let i = 0; i < raw.length;) {
    if (isNumWord(raw[i]!) && !(raw[i] === 'oh' && !(i > 0 && raw[i - 1]! in UNITS))) {
      let j = i
      while (
        j < raw.length &&
        (isNumWord(raw[j]!) || (raw[j] === 'and' && j + 1 < raw.length && isNumWord(raw[j + 1]!)))
      )
        j++
      // Longest prefix of the run that reads as one number ("five one" → 5, then 1).
      let k = j
      while (k > i && runValue(raw.slice(i, k)) === null) k--
      if (k > i) {
        out.push(String(runValue(raw.slice(i, k))))
        i = k
        continue
      }
    }
    // Punctuation only separates numbers ("five, one left").
    if (raw[i] !== '|') out.push(raw[i]!)
    i++
  }
  return out
}

const NUM = /^\d+(?:\.\d+)?$/
const LB = new Set(['lb', 'lbs', 'pound', 'pounds'])
const KG = new Set(['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'kilograms'])
const FILLER = new Set([
  'for',
  'x',
  'times',
  'reps',
  'rep',
  'at',
  'with',
  'and',
  'a',
  'the',
  'set',
  'of',
  'did',
  'i',
  'just',
  'got',
  'on',
  'my',
  'side',
  'arm',
  'leg',
  'hand',
  'per',
])

export function parseSetText(text: string, ctx: ParseContext): ParsedSet {
  const tokens = tokenize(text)
  const used = new Array<boolean>(tokens.length).fill(false)
  const take = (...idx: number[]) => idx.forEach((i) => (used[i] = true))
  const res: ParsedSet = {
    text,
    exerciseId: null,
    load: null,
    reps: null,
    durationSec: null,
    rir: null,
    rpe: null,
    side: null,
    setType: null,
    assumptions: [],
    issues: [],
    leftover: [],
  }
  const at = (i: number) => tokens[i] ?? ''
  const num = (i: number) => (NUM.test(at(i)) ? Number(at(i)) : null)

  // Set type.
  for (let i = 0; i < tokens.length; i++) {
    const w = at(i)
    const next = at(i + 1)
    if ((w === 'warm' && next === 'up') || w === 'warmup') {
      res.setType = 'warmup'
      take(i, ...(w === 'warm' ? [i + 1] : []))
    } else if ((w === 'back' && next === 'off') || w === 'backoff') {
      res.setType = 'backoff'
      take(i, ...(w === 'back' ? [i + 1] : []))
    } else if (w === 'top' && (next === 'set' || next === 'single')) {
      res.setType = 'top'
      take(i)
    } else if (w === 'amrap') {
      res.setType = 'amrap'
      take(i)
    } else if ((w === 'drop' && next === 'set') || w === 'dropset') {
      res.setType = 'drop'
      take(i, ...(w === 'drop' ? [i + 1] : []))
    } else if (w === 'working' && next === 'set') {
      res.setType = 'working'
      take(i)
    }
  }

  // Effort: "1 left", "2 in the tank", "2 in reserve", "rir 2", "2 rir", "rpe 8", "at 8 rpe".
  for (let i = 0; i < tokens.length; i++) {
    const n = num(i)
    if (n !== null && !used[i]) {
      if (at(i + 1) === 'left' && !['side', 'arm', 'leg', 'hand'].includes(at(i + 2))) {
        res.rir = n
        take(i, i + 1)
        continue
      }
      if (
        at(i + 1) === 'in' &&
        (at(i + 2) === 'reserve' || (at(i + 2) === 'the' && at(i + 3) === 'tank'))
      ) {
        res.rir = n
        take(i, i + 1, i + 2, ...(at(i + 2) === 'the' ? [i + 3] : []))
        continue
      }
      // "2 rir" / "8 rpe" — unless a number follows the keyword ("for 5 rir 2").
      if (at(i + 1) === 'rir' && num(i + 2) === null) {
        res.rir = n
        take(i, i + 1)
        continue
      }
      if (at(i + 1) === 'rpe' && num(i + 2) === null) {
        res.rpe = n
        take(i, i + 1, ...(at(i - 1) === 'at' ? [i - 1] : []))
        continue
      }
    }
    if (at(i) === 'rir' && num(i + 1) !== null && !used[i]) {
      res.rir = num(i + 1)
      take(i, i + 1)
    }
    if (at(i) === 'rpe' && num(i + 1) !== null && !used[i]) {
      res.rpe = num(i + 1)
      take(i, i + 1)
    }
  }

  // Side.
  for (let i = 0; i < tokens.length; i++)
    if (!used[i] && (at(i) === 'left' || at(i) === 'right')) {
      res.side = at(i) as 'left' | 'right'
      take(i)
    }

  // Duration (holds): "45 seconds", "1 min".
  for (let i = 0; i < tokens.length; i++) {
    const n = num(i)
    if (n === null || used[i]) continue
    if (['s', 'sec', 'secs', 'second', 'seconds'].includes(at(i + 1))) {
      res.durationSec = n
      take(i, i + 1)
    } else if (['min', 'mins', 'minute', 'minutes'].includes(at(i + 1))) {
      res.durationSec = n * 60
      take(i, i + 1)
    }
  }

  // Reps: "for 5", "x 5", "times 5", "5 reps".
  for (let i = 0; i < tokens.length; i++) {
    if (used[i]) continue
    if (['for', 'x', 'times'].includes(at(i)) && num(i + 1) !== null && !used[i + 1]) {
      res.reps = num(i + 1)
      take(i, i + 1, ...(['reps', 'rep'].includes(at(i + 2)) ? [i + 2] : []))
      break
    }
    if (num(i) !== null && ['reps', 'rep'].includes(at(i + 1))) {
      res.reps = num(i)
      take(i, i + 1)
      break
    }
  }

  // Load: body weight, "same", or the first number left (with its unit).
  for (let i = 0; i < tokens.length; i++) {
    if (used[i]) continue
    if (at(i) === 'bodyweight' || at(i) === 'bw' || (at(i) === 'body' && at(i + 1) === 'weight')) {
      take(i, ...(at(i) === 'body' ? [i + 1] : []))
      const p = tokens.findIndex((t, k) => !used[k] && t === 'plus')
      const added = p >= 0 ? num(p + 1) : null
      if (p >= 0 && added !== null) {
        const u = at(p + 2)
        take(p, p + 1, ...(LB.has(u) || KG.has(u) ? [p + 2] : []))
        res.load = {
          kind: 'bodyweight',
          added: { value: added, unit: KG.has(u) ? 'kg' : LB.has(u) ? 'lb' : ctx.unit },
        }
      } else res.load = { kind: 'bodyweight', added: null }
      break
    }
    if (at(i) === 'same') {
      res.load = { kind: 'same' }
      take(i, ...(at(i + 1) === 'weight' ? [i + 1] : []))
      break
    }
  }
  if (!res.load)
    for (let i = 0; i < tokens.length; i++) {
      const n = num(i)
      if (n === null || used[i]) continue
      const u = at(i + 1)
      const unit = KG.has(u) ? 'kg' : LB.has(u) ? 'lb' : null
      res.load = { kind: 'mass', value: n, unit: unit ?? ctx.unit, unitStated: unit !== null }
      take(i, ...(unit ? [i + 1] : []))
      break
    }
  // "245 5" (load then reps, no keyword): a second bare number becomes reps.
  if (res.reps === null && res.load?.kind === 'mass') {
    const k = tokens.findIndex((t, idx) => !used[idx] && NUM.test(t))
    if (k >= 0) {
      res.reps = Number(tokens[k])
      take(k)
      res.assumptions.push('Read the second number as reps.')
    }
  }

  // Exercise: the longest run of remaining words that matches a name or alias exactly or as a prefix.
  const words = tokens
    .map((t, i) => ({ t, i }))
    .filter((x) => !used[x.i] && !NUM.test(x.t) && !FILLER.has(x.t) && !LB.has(x.t) && !KG.has(x.t))
  let best: { id: string; score: number; idx: number[] } | null = null
  for (let len = Math.min(4, words.length); len >= 1 && !best; len--)
    for (let s = 0; s + len <= words.length; s++) {
      const phrase = words
        .slice(s, s + len)
        .map((w) => w.t)
        .join(' ')
      if (normalize(phrase).length < 3) continue
      for (const e of ctx.exercises) {
        if (e.deprecated) continue
        const sc = scoreMatch(e, phrase)
        if (
          sc >= 75 &&
          (!best || sc > best.score || (sc === best.score && e.category === 'competition'))
        )
          best = { id: e.id, score: sc, idx: words.slice(s, s + len).map((w) => w.i) }
      }
    }
  if (best) {
    res.exerciseId = best.id
    take(...best.idx)
  }
  res.leftover = tokens.filter((t, i) => !used[i] && !FILLER.has(t))

  // Clarifications and assumptions.
  const ex = (best && ctx.exercises.find((e) => e.id === best!.id)) || ctx.current
  const timed = ex?.tracking === 'time'
  if (timed) {
    if (res.durationSec === null) res.issues.push('How long was the hold?')
  } else if (res.reps === null) res.issues.push('How many reps?')
  const needsLoad = ex
    ? ['total', 'per-hand', 'stack', 'plate-loaded'].includes(ex.loadConvention)
    : false
  if (needsLoad && !res.load) res.issues.push('What weight?')
  if (res.load?.kind === 'mass' && !res.load.unitStated)
    res.assumptions.push(`Weight in ${ctx.unit} (your unit).`)
  if (
    res.load?.kind === 'mass' &&
    (res.load.value <= 0 || res.load.value > (res.load.unit === 'kg' ? 500 : 1100))
  )
    res.issues.push('That weight looks off — check it.')
  if (res.reps !== null && (res.reps < 0 || res.reps > 100 || !Number.isInteger(res.reps)))
    res.issues.push('Reps look off — check them.')
  if (res.rir !== null && (res.rir < 0 || res.rir > 10))
    res.issues.push('Reps in reserve should be 0–10.')
  if (res.rpe !== null && (res.rpe < 1 || res.rpe > 10)) res.issues.push('RPE should be 1–10.')
  if (ex?.laterality === 'unilateral' && !res.side)
    res.assumptions.push('Side not said — the current side is kept.')
  if (res.leftover.length) res.assumptions.push(`Ignored: “${res.leftover.join(' ')}”.`)
  return res
}
