import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { navigate } from '../../app/router'
import { formatLocalDate } from '../../domain/time/time'
import { formatMass } from '../../domain/units/mass'
import { SectionTitle } from '../../ui/primitives'
import type { SetLog } from '../../data/records'

/** Recent actual sets for one exercise, grouped by session (newest first). */
export function ExerciseHistory({ exerciseId }: { exerciseId: string }) {
  const { db } = useDb()
  const profile = useProfile()
  const unit = profile?.unitSystem ?? 'lb'
  const sets = useLiveQuery(
    async () =>
      (await db.sets.where('exerciseId').equals(exerciseId).toArray()).filter(
        (s) => s.deletedAt === null && s.setType !== 'warmup',
      ),
    [db, exerciseId],
  )
  if (!sets || sets.length === 0) return null
  const bySession = new Map<string, SetLog[]>()
  for (const s of sets.sort((a, b) => b.completedAt - a.completedAt)) {
    const list = bySession.get(s.sessionId) ?? []
    list.push(s)
    bySession.set(s.sessionId, list)
  }
  const recent = [...bySession.entries()].slice(0, 5)
  return (
    <>
      <SectionTitle>Your recent sets</SectionTitle>
      <ul className="card divide-y divide-[var(--line)] p-0">
        {recent.map(([sessionId, list]) => (
          <li key={sessionId}>
            <button
              type="button"
              className="flex w-full items-baseline justify-between gap-3 px-4 py-3 text-left hover:bg-surface-2"
              onClick={() => navigate({ name: 'session-review', id: sessionId })}
            >
              <span className="text-[14px] text-text-2">
                {formatLocalDate(list[0]!.localDate, { withYear: true })}
              </span>
              <span className="num text-right text-[15px] font-semibold">
                {list
                  .slice()
                  .reverse()
                  .map((s) =>
                    s.setType === 'timed'
                      ? `${Math.round(s.durationSec ?? 0)}s`
                      : `${s.loadKg !== null && s.loadConvention !== 'none' ? formatMass(s.loadKg, unit, { entered: s.entered, withUnit: false }) : 'BW'}×${s.reps ?? 0}`,
                  )
                  .join(', ')}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
