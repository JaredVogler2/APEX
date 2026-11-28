/**
 * Proactive, local check-in prompts (no AI): ask about an area the day after pain was logged, and
 * follow up on areas that are currently cautioned or paused.
 */
import type { RegionId } from '../body/regions'
import { dayNumber, type LocalDate } from '../time/time'
import type { RegionState, SymptomLike } from './safety'

export interface CheckinPrompt {
  region: RegionId
  reason: 'after-pain' | 'follow-up'
  sessionId: string | null
  message: string
}

export function pendingCheckins(args: {
  sessions: readonly { id: string; localDate: LocalDate; status: string; deletedAt: number | null }[]
  sets: readonly { sessionId: string; painScore: number | null; painRegion: RegionId | null; deletedAt: number | null }[]
  symptoms: readonly SymptomLike[]
  regions: readonly RegionState[]
  asOf: LocalDate
}): CheckinPrompt[] {
  const today = dayNumber(args.asOf)
  const out = new Map<RegionId, CheckinPrompt>()
  const lastCheck = (region: RegionId) => args.symptoms.filter((s) => s.deletedAt === null && s.region === region).reduce<number | null>((m, s) => Math.max(m ?? -Infinity, dayNumber(s.localDate)), null)
  const recent = args.sessions.filter((s) => s.deletedAt === null && s.status === 'completed' && today - dayNumber(s.localDate) >= 1 && today - dayNumber(s.localDate) <= 3).sort((a, b) => dayNumber(b.localDate) - dayNumber(a.localDate))
  for (const sess of recent) {
    for (const set of args.sets) {
      if (set.deletedAt !== null || set.sessionId !== sess.id || !set.painRegion || (set.painScore ?? 0) < 1) continue
      const lc = lastCheck(set.painRegion)
      if (lc !== null && lc > dayNumber(sess.localDate)) continue
      if (!out.has(set.painRegion)) out.set(set.painRegion, { region: set.painRegion, reason: 'after-pain', sessionId: sess.id, message: 'You noted discomfort here during your last session. How does it feel today?' })
    }
  }
  for (const r of args.regions) {
    if (r.level === 'monitor' || out.has(r.region)) continue
    const lc = lastCheck(r.region)
    if (lc === null || today - lc >= 1) out.set(r.region, { region: r.region, reason: 'follow-up', sessionId: null, message: r.level === 'caution' ? 'Loads are on hold here. A quick check-in tells APEX whether it is settling.' : 'Loading is paused here. Check in when it has calmed down or after you have seen a clinician.' })
  }
  return [...out.values()].sort((a, b) => a.region.localeCompare(b.region))
}
