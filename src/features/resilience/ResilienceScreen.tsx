import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { useAttempt } from '../../app/useAttempt'
import { back, navigate } from '../../app/router'
import { useCatalog, useEquipment } from '../../app/useCatalog'
import { useResilience } from '../../app/useResilience'
import { useTodayPlan } from '../../app/useToday'
import { addSlot, getActiveSession, startSession } from '../../data/repositories/sessions'
import { deleteSymptomPermanently, putBackSymptom } from '../../data/repositories/symptoms'
import { REGION_LABEL, TISSUE_LABEL, type RegionId } from '../../domain/body/regions'
import { getExercise } from '../../domain/catalog/catalog'
import { suggestConditioning } from '../../domain/resilience/conditioning'
import { areaStatusLabel, summarizeAreas } from '../../domain/resilience/groups'
import { defaultPrescription } from '../../domain/session/drafts'
import { formatLocalDate, formatMinutes } from '../../domain/time/time'
import { Button, IconButton } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Badge, Banner, Card, EmptyState, SectionTitle, Skeleton } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { BackButton } from '../settings/SettingsPage'
import { screenIntents } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'
import { HoldTimer } from '../session/HoldTimer'
import { CheckinSheet } from './CheckinSheet'
import { TempoGuide } from './TempoGuide'
import { TendonWeek } from './TendonWeek'
import { BodyMapPanel } from '../body/BodyMapPanel'

export function ResilienceScreen() {
  const { db, ctx } = useDb()
  const attempt = useAttempt()
  const res = useResilience()
  const { exercises } = useCatalog()
  const { inventory, equipment } = useEquipment()
  const active = useLiveQuery(() => getActiveSession(db), [db])
  const [checkin, setCheckin] = useState<{ open: boolean; region: RegionId | null }>({ open: false, region: null })
  const [tool, setTool] = useState<null | 'iso' | 'tempo'>(null)
  const [iso, setIso] = useState<{ sec: number | null; measured: boolean }>({ sec: null, measured: false })
  const areas = useMemo(() => (res ? summarizeAreas(res.exposure, res.constraints) : []), [res])
  const { state: planner } = useTodayPlan()
  // The weekly plan has its own tendon work; these are for tendons it leaves out.
  const tendon = planner?.input.tendon
  const suggestions = useMemo(
    () => (res ? suggestConditioning({ pool: exercises, exposure: res.exposure, constraints: res.constraints, inventory: (equipment?.length ?? 0) > 0 ? inventory : null, mainLifts: ['bench', 'squat', 'deadlift'], maxItems: 2, covered: new Set(tendon?.items.flatMap((i) => i.tissues)) }) : []),
    [res, exercises, inventory, equipment, tendon],
  )

  if (!res || !planner) return <div className="mx-auto max-w-3xl space-y-3 px-4 pt-10"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>

  const addConditioning = () => attempt(async () => {
    const drafts = suggestions.map((s) => ({ exerciseId: s.exercise.id, equipmentId: null, role: 'resilience' as const, prescription: defaultPrescription(s.exercise, { sets: 2, role: 'resilience' }), supersetGroup: null, rationale: s.reason }))
    if (active) for (const d of drafts) await addSlot(ctx(), active.id, d)
    const id = active?.id ?? (await startSession(ctx(), { kind: 'freeform', title: 'Tendon conditioning', timeBudgetMin: 15, slots: drafts })).id
    navigate({ name: 'session', id })
  }, active ? 'Added to your workout.' : undefined, { tone: 'good', failed: 'Could not start.' })

  return (
    <div className="mx-auto max-w-5xl px-4 pb-12">
      <header className="safe-top">
        <BackButton label="Back" onClick={() => back({ name: 'train' })} />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-[28px] font-bold leading-tight">Resilience</h1>
            <p className="text-[14px] text-text-2">Tendon and connective-tissue loading from your logs, plus how you feel.</p>
            <AskApex intents={screenIntents('resilience')} className="mt-2" />
          </div>
          <Button variant="primary" icon="heartPulse" className="shrink-0 whitespace-nowrap" onClick={() => setCheckin({ open: true, region: null })}>Check in</Button>
        </div>
      </header>

      {res.constraints.messages.length ? (
        <div className="mt-4 space-y-2">
          {res.constraints.messages.map((m, i) => (
            <Banner key={i} tone={m.level === 'urgent' || m.level === 'stop' ? 'bad' : m.level === 'caution' ? 'warn' : 'info'} title={m.title} role={m.level === 'urgent' || m.level === 'stop' ? 'alert' : undefined}>{m.body}</Banner>
          ))}
        </div>
      ) : null}

      {res.prompts.length ? (
        <div className="mt-4 space-y-2">
          {res.prompts.map((p) => (
            <Card key={p.region} className="flex items-center gap-3">
              <Icon name="heartPulse" size={22} className="shrink-0 text-accent-ink" />
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{REGION_LABEL[p.region]}</p>
                <p className="text-[14px] text-text-2">{p.message}</p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setCheckin({ open: true, region: p.region })}>Check in</Button>
            </Card>
          ))}
        </div>
      ) : null}

      <TendonWeek planner={planner} />

      <div className="mt-6">
        <BodyMapPanel
          defaultMode="focus"
          areas={areas}
          focusList={
        <section aria-labelledby="areas-h">
          <h2 id="areas-h" className="sr-only">Areas</h2>
          <ul className="card divide-y divide-[var(--line)] p-0">
            {areas.map((a) => {
              const lbl = areaStatusLabel(a.status)
              const pct = a.baselineUnits ? Math.min(1.6, a.unitsLast7 / a.baselineUnits) / 1.6 : a.unitsLast7 > 0 ? 0.5 : 0
              return (
                <li key={a.group.id} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{a.group.label}</span>
                    <Badge tone={lbl.tone === 'neutral' ? 'neutral' : lbl.tone}>{lbl.text}</Badge>
                  </div>
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden>
                    <div className="h-full rounded-full bg-accent-bright" style={{ width: `${pct * 100}%` }} />
                  </div>
                  <p className="num mt-1 text-[12px] text-text-3">
                    Last 7 days {a.unitsLast7.toFixed(1)} exposure units{a.baselineUnits !== null ? ` · usual ${a.baselineUnits.toFixed(1)}` : ''}{a.targetedLast7 > 0 ? ` · targeted ${a.targetedLast7.toFixed(1)}` : ''}
                    {a.lastExerciseId ? ` · last: ${getExercise(a.lastExerciseId)?.name ?? '—'}${a.daysSince !== null ? ` (${a.daysSince === 0 ? 'today' : `${a.daysSince}d ago`})` : ''}` : ''}
                  </p>
                  {a.idle.length ? <p className="mt-0.5 text-[12px] text-text-3">No work for 2+ weeks: {a.idle.map((t) => TISSUE_LABEL[t].toLowerCase()).join(', ')}</p> : null}
                </li>
              )
            })}
          </ul>
        </section>
          }
        />
      </div>

      <SectionTitle>Extra conditioning</SectionTitle>
      <Card>
        {suggestions.length ? (
          <div className="space-y-3">
            {suggestions.map((s) => (
              <div key={s.exercise.id} className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <button type="button" className="reach text-left font-semibold underline-offset-2 hover:underline" onClick={() => navigate({ name: 'exercise', id: s.exercise.id })}>{s.exercise.name}</button>
                  <p className="text-[13px] text-text-2">2 sets · {s.reason}</p>
                </div>
                <Badge className="shrink-0 whitespace-nowrap">≈ {formatMinutes(s.estSec)}</Badge>
              </div>
            ))}
            <Button variant="primary" block icon="plus" onClick={() => void addConditioning()}>{active ? 'Add to current workout' : 'Start conditioning'}</Button>
            <p className="text-[12px] text-text-3">Optional — fits in a few minutes. Skipped automatically for areas with symptoms or restrictions.</p>
          </div>
        ) : (
          <p className="text-[14px] text-text-2">Nothing to suggest right now{res.constraints.level !== 'none' ? ' — areas with symptoms are excluded' : ''}.</p>
        )}
      </Card>

      <SectionTitle>Tools</SectionTitle>
      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={() => setTool('iso')} className="card flex flex-col items-start gap-1 p-4 text-left">
          <Icon name="timer" size={22} className="text-accent-ink" />
          <span className="font-semibold">Isometric timer</span>
          <span className="text-[13px] text-text-2">Time a hold</span>
        </button>
        <button type="button" onClick={() => setTool('tempo')} className="card flex flex-col items-start gap-1 p-4 text-left">
          <Icon name="activity" size={22} className="text-accent-ink" />
          <span className="font-semibold">Tempo guide</span>
          <span className="text-[13px] text-text-2">Pace slow reps</span>
        </button>
      </div>

      <SectionTitle action={<button type="button" className="reach text-[13px] font-semibold text-accent-ink" onClick={() => navigate({ name: 'settings-section', section: 'restrictions' })}>Restrictions</button>}>Recent check-ins</SectionTitle>
      {res.symptoms.length === 0 ? (
        <Card><EmptyState icon="heartPulse" title="No check-ins yet">Check in before or after training, or the next morning, when something feels off. It's optional.</EmptyState></Card>
      ) : (
        <ul className="card divide-y divide-[var(--line)] p-0">
          {[...res.symptoms].reverse().slice(0, 20).map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">{REGION_LABEL[s.region]} · {s.pain}/10{s.quality ? ` · ${s.quality}` : ''}</span>
                <span className="block text-[13px] text-text-2">{formatLocalDate(s.localDate, { withYear: true })} · {s.phase.replace('-', ' ')}{Object.values(s.redFlags).some(Boolean) ? ' · warning signs noted' : ''}</span>
              </span>
              {/* Nothing of it is kept but what Undo needs while its message shows. */}
              <IconButton
                icon="trash"
                label={`Delete check-in permanently: ${REGION_LABEL[s.region]}, ${formatLocalDate(s.localDate)}`}
                onClick={() =>
                  void attempt(async () => {
                    const gone = await deleteSymptomPermanently(ctx(), s.id)
                    return () => putBackSymptom(ctx(), gone)
                  }, 'Check-in deleted permanently.')
                }
              />
            </li>
          ))}
        </ul>
      )}

      <CheckinSheet open={checkin.open} region={checkin.region} onClose={() => setCheckin({ open: false, region: null })} phase="general" />
      <Sheet open={tool === 'iso'} onClose={() => { setTool(null); setIso({ sec: null, measured: false }) }} title="Isometric timer">
        <div className="pb-2"><HoldTimer target={30} value={iso} onChange={setIso} /></div>
        <p className="pb-2 text-[12px] text-text-3">Sub-maximal holds only (about 7/10 effort). Stop if pain rises.</p>
      </Sheet>
      <Sheet open={tool === 'tempo'} onClose={() => setTool(null)} title="Tempo guide">
        <div className="pb-2"><TempoGuide tempo={{ ecc: 3, pauseBottom: 1, con: 2, pauseTop: 0 }} reps={8} /></div>
      </Sheet>
    </div>
  )
}
