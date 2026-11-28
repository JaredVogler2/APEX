/**
 * Exercise search: forgiving matching on names, aliases, patterns and muscles with deterministic
 * ranking. Pure; the UI supplies favorites/recents.
 */
import type { CatalogExercise, MovementPattern } from './types'

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export const PATTERN_GROUPS = {
  squat: { label: 'Squat', patterns: ['squat', 'lunge', 'single-leg', 'knee-extension'] },
  bench: {
    label: 'Bench & press',
    patterns: ['horizontal-press', 'incline-press', 'vertical-press', 'dip', 'chest-fly'],
  },
  deadlift: { label: 'Deadlift & hinge', patterns: ['hinge', 'hip-extension', 'knee-flexion'] },
  pull: { label: 'Pull', patterns: ['horizontal-pull', 'vertical-pull', 'scapular'] },
  arms: {
    label: 'Arms & shoulders',
    patterns: [
      'elbow-flexion',
      'elbow-extension',
      'shoulder-abduction',
      'shoulder-external-rotation',
      'wrist',
    ],
  },
  legs: {
    label: 'Hips & calves',
    patterns: ['hip-abduction', 'hip-adduction', 'calf-raise', 'reactive'],
  },
  core: {
    label: 'Core, carry & grip',
    patterns: [
      'core-anti-extension',
      'core-anti-rotation',
      'core-flexion',
      'carry',
      'grip',
      'neck',
    ],
  },
} as const satisfies Record<string, { label: string; patterns: readonly MovementPattern[] }>
export type PatternGroup = keyof typeof PATTERN_GROUPS

export function patternGroupOf(p: MovementPattern): PatternGroup | null {
  for (const [k, g] of Object.entries(PATTERN_GROUPS))
    if ((g.patterns as readonly string[]).includes(p)) return k as PatternGroup
  return null
}

export interface SearchOptions {
  readonly group?: PatternGroup | null
  readonly onlyResilience?: boolean
  readonly favorites?: ReadonlySet<string>
  readonly onlyFavorites?: boolean
  readonly recent?: ReadonlyMap<string, number>
  readonly available?: (e: CatalogExercise) => boolean
  readonly onlyAvailable?: boolean
}

function haystack(e: CatalogExercise): { name: string; aliases: string[]; extra: string } {
  return {
    name: normalize(e.name),
    aliases: e.aliases.map(normalize),
    extra: normalize([e.pattern, ...e.primary, ...e.secondary, e.category, ...e.tags].join(' ')),
  }
}

export function scoreMatch(e: CatalogExercise, query: string): number {
  const q = normalize(query)
  if (!q) return 1
  const h = haystack(e)
  if (h.name === q || h.aliases.includes(q)) return 100
  if (h.name.startsWith(q)) return 85
  if (h.aliases.some((a) => a.startsWith(q))) return 75
  const words = h.name.split(' ')
  if (words.some((w) => w.startsWith(q))) return 65
  if (h.name.includes(q) || h.aliases.some((a) => a.includes(q))) return 50
  const tokens = q.split(' ')
  const all = `${h.name} ${h.aliases.join(' ')} ${h.extra}`
  if (tokens.every((t) => all.includes(t))) return 30
  return 0
}

export function searchExercises(
  pool: readonly CatalogExercise[],
  query: string,
  opts: SearchOptions = {},
): CatalogExercise[] {
  const scored: { e: CatalogExercise; s: number }[] = []
  for (const e of pool) {
    if (e.deprecated) continue
    if (opts.group && patternGroupOf(e.pattern) !== opts.group) continue
    if (opts.onlyResilience && e.category !== 'resilience') continue
    if (opts.onlyFavorites && !opts.favorites?.has(e.id)) continue
    if (opts.onlyAvailable && opts.available && !opts.available(e)) continue
    const s = scoreMatch(e, query)
    if (s <= 0) continue
    let bonus = 0
    if (opts.favorites?.has(e.id)) bonus += 8
    const r = opts.recent?.get(e.id)
    if (r) bonus += 5
    if (e.category === 'competition') bonus += 3
    scored.push({ e, s: s + bonus })
  }
  const hasQuery = normalize(query).length > 0
  return scored
    .sort(
      (a, b) =>
        b.s - a.s ||
        (hasQuery ? 0 : (opts.recent?.get(b.e.id) ?? 0) - (opts.recent?.get(a.e.id) ?? 0)) ||
        a.e.name.localeCompare(b.e.name),
    )
    .map((x) => x.e)
}
