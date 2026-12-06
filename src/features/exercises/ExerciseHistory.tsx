import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { navigate } from '../../app/router'
import { formatLocalDate } from '../../domain/time/time'
import { formatLoggedSet } from '../../domain/session/formatLoggedSet'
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
  const rows = recent.map(([sessionId, list]) => (
          <li key={sessionId}>
            <button
              type="button"
              className="w-full px-4 py-3 text-left hover:bg-surface-2"
              onClick={() => navigate({ name: 'session-review', id: sessionId })}
            >
              <span className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold">
                  {formatLocalDate(list[0]!.localDate, { withYear: true })}
                </span>
                <span className="text-text-2">
                  {list.length} {list.length === 1 ? 'set' : 'sets'}
                </span>
              </span>
              <span className="mt-2 flex flex-wrap gap-1.5">
                {list
                  .slice()
                  .reverse()
                  .map((s) => (
                    <span
                      key={s.id}
                      className="num max-w-full break-words rounded-lg bg-surface-2 px-2 py-1 text-sm"
                    >
                      {formatLoggedSet(s, unit)}
                      {s.side !== 'both' && ` · ${s.side}`}
                      {s.rir !== null ? ` · RIR ${s.rir}` : s.rpe !== null ? ` · RPE ${s.rpe}` : ''}
                    </span>
            ))
  return (
    <>
      <SectionTitle>Your recent sets</SectionTitle>
      <div className="card p-0">
        <ul>{rows[0]}</ul>
        {rows.length > 1 && (
          <details className="border-t border-line">
            <summary className="min-h-11 cursor-pointer px-4 py-3 text-sm font-semibold text-accent-ink">
              {rows.length - 1} earlier {rows.length === 2 ? 'workout' : 'workouts'}
            </summary>
            <ul className="divide-y divide-[var(--line)]">{rows.slice(1)}</ul>
          </details>
        )}
      </div>
    </>
  )
}
