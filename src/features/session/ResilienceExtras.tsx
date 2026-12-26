import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { useAttempt } from '../../app/useAttempt'
import { addSymptom, deleteSymptomPermanently, NO_RED_FLAGS } from '../../data/repositories/symptoms'
import { REGION_LABEL, REGION_TISSUES, REGION_IDS, type RegionId, type TissueId } from '../../domain/body/regions'
import type { CatalogExercise } from '../../domain/catalog/types'
import { classifySymptom } from '../../domain/resilience/safety'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../ui/Toast'
import { TempoGuide } from '../resilience/TempoGuide'
import { CheckinSheet } from '../resilience/CheckinSheet'

export function regionForTissue(t: TissueId): RegionId {
  const preferred: Partial<Record<TissueId, RegionId>> = { 'pec-tendon': 'chest', 'distal-triceps': 'elbow', 'patellar-tendon': 'knee', 'achilles-tendon': 'achilles-ankle', 'adductor-tendons': 'groin', 'proximal-hamstring': 'hamstring' }
  return preferred[t] ?? REGION_IDS.find((r) => REGION_TISSUES[r].includes(t)) ?? 'shoulder'
}

const CHIPS = [
  { range: '0', label: 'None', pain: 0 },
  { range: '1–2', label: 'Mild', pain: 2 },
  { range: '3–4', label: 'Moderate', pain: 4 },
  { range: '5+', label: 'High', pain: 6 },
] as const

/** Tempo boxes and a one-tap symptom check for tendon-conditioning exercises in the runner. */
export function ResilienceExtras({ ex, tempo, reps, sessionId }: { ex: CatalogExercise; tempo: { ecc: number; pauseBottom: number; con: number; pauseTop: number } | null; reps: number | null; sessionId: string }) {
  const { ctx } = useDb()
  const toast = useToast()
  const attempt = useAttempt()
  const [picked, setPicked] = useState<{ pain: number; id: string } | null>(null)
  const [details, setDetails] = useState(false)
  const focus = ex.resilience?.focus[0] ?? null
  const region = focus ? regionForTissue(focus) : null
  return (
    <div className="mt-3 space-y-3">
      {tempo ? <TempoGuide tempo={tempo} reps={reps} /> : null}
      {ex.category === 'resilience' && region ? (
        <section className="rounded-2xl border border-[var(--card-border)] bg-surface p-3" aria-label="Symptom check-in">
          <p className="flex items-center gap-2 text-[14px] font-semibold"><Icon name="heartPulse" size={16} className="text-accent-ink" /> How does your {REGION_LABEL[region].toLowerCase()} feel?</p>
          <div className="mt-2 grid grid-cols-4 gap-1.5">
            {CHIPS.map((c) => (
              <button
                key={c.pain}
                type="button"
                aria-pressed={picked?.pain === c.pain}
                onClick={() =>
                  void attempt(async () => {
                    const rec = await addSymptom(ctx(), { phase: 'during', region, side: null, pain: c.pain, quality: null, morningStiffnessMin: null, redFlags: NO_RED_FLAGS, sessionId, exerciseId: ex.id })
                    setPicked({ pain: c.pain, id: rec.id })
                    // A re-tap corrects the quick check instead of stacking a second record.
                    if (picked) await deleteSymptomPermanently(ctx(), picked.id)
                    const lvl = classifySymptom(rec)
                    if (lvl === 'caution' || lvl === 'stop') {
                      toast({ message: lvl === 'stop' ? 'Stop this exercise. Loading this area is paused.' : 'Noted — keep it easy and don’t add load to this area today.', tone: 'warn' })
                      if (lvl === 'stop') setDetails(true)
                    } else toast({ message: 'Noted.', tone: 'good' })
                  })
                }
                className={cx('min-h-11 rounded-xl border py-1 leading-tight', picked?.pain === c.pain ? 'border-accent-bright bg-accent-soft text-accent-ink' : 'border-line text-text-2')}
              >
                <span className="num block text-[14px] font-bold">{c.range}</span>
                <span className="block text-[12px] font-medium">{c.label}</span>
              </button>
            ))}
          </div>
          <button type="button" className="mt-1 flex min-h-11 items-center text-[13px] font-semibold text-accent-ink underline-offset-2 hover:underline" onClick={() => setDetails(true)}>More detail / warning signs</button>
        </section>
      ) : null}
      <CheckinSheet open={details} onClose={() => setDetails(false)} region={region} phase="during" sessionId={sessionId} exerciseId={ex.id} />
    </div>
  )
}
