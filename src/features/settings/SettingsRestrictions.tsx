import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { useAttempt } from '../../app/useAttempt'
import { useNow } from '../../app/useNow'
import { RepoError } from '../../data/errors'
import { listRestrictions, removeRestriction, restoreRestriction, saveRestriction } from '../../data/repositories/symptoms'
import type { Restriction } from '../../data/records'
import { REGION_IDS, REGION_LABEL, type RegionId } from '../../domain/body/regions'
import { getExercise } from '../../domain/catalog/catalog'
import { addDays, formatLocalDate, localDateOf, systemClock } from '../../domain/time/time'
import { fromKg, toKg } from '../../domain/units/mass'
import { parseNumber } from '../../domain/units/number'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Banner, Card, EmptyState, Field, SectionTitle, Segmented, TextInput } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { useAsk } from '../../ui/useAsk'
import { ExerciseBrowser } from '../exercises/ExerciseBrowser'
import { SettingsPage } from './SettingsPage'

const RULE_LABEL: Record<Restriction['rule'], string> = { avoid: 'Avoid', 'no-progression': 'No load increases', 'max-load': 'Maximum load', 'rom-limit': 'Range-of-motion limit' }

const positive = (text: string): number | null => {
  const n = parseNumber(text)
  return n !== null && n > 0 ? n : null
}

export function SettingsRestrictions() {
  const { db, ctx } = useDb()
  const profile = useProfile()
  const toast = useToast()
  const attempt = useAttempt()
  const list = useLiveQuery(() => listRestrictions(db), [db])
  const unit = profile?.unitSystem ?? 'lb'
  const now = useNow(60_000)
  const today = localDateOf(now, systemClock.timeZone())
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const [origin, setOrigin] = useState<Restriction['origin']>('clinician')
  const [rule, setRule] = useState<Restriction['rule']>('avoid')
  const [regions, setRegions] = useState<RegionId[]>([])
  const [exerciseIds, setExerciseIds] = useState<string[]>([])
  const [maxLoad, setMaxLoad] = useState('')
  const [weeks, setWeeks] = useState('4')
  const [note, setNote] = useState('')
  const { area, asked, ask } = useAsk<'where' | 'max' | 'weeks'>()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const limit = positive(maxLoad)
  const inWeeks = positive(weeks)

  async function save() {
    ask(null)
    setError(null)
    if (!regions.length && !exerciseIds.length) return ask('where')
    if (rule === 'max-load' && !limit) return ask('max')
    if (weeks.trim() && !inWeeks) return ask('weeks')
    setBusy(true)
    try {
      await saveRestriction(ctx(), {
        origin, rule, regions, exerciseIds, patterns: [],
        maxLoadKg: rule === 'max-load' ? toKg(limit!, unit) : null,
        startsOn: today, reviewOn: inWeeks ? addDays(today, Math.round(inWeeks * 7)) : null, active: true,
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      setOpen(false)
      setRegions([]); setExerciseIds([]); setMaxLoad(''); setNote('')
      toast({ message: 'Restriction saved. Plans will respect it.', tone: 'good' })
    } catch (e) {
      setError(e instanceof RepoError ? e.userMessage : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <SettingsPage title="Restrictions" subtitle="Limits from a clinician, or ones you set yourself. APEX follows them; it never decides them.">
      <SectionTitle>Active</SectionTitle>
      {list && list.length === 0 ? <Card><EmptyState icon="stethoscope" title="No restrictions">Add one if a clinician has given you limits, or to avoid something for a while.</EmptyState></Card> : null}
      <div className="space-y-3">
        {(list ?? []).map((r) => (
          <Card key={r.id}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">{RULE_LABEL[r.rule]}{r.rule === 'max-load' && r.maxLoadKg ? ` · ${Math.round(fromKg(r.maxLoadKg, unit) * 10) / 10} ${unit}` : ''}</p>
                <p className="text-[14px] text-text-2">{[...r.regions.map((x) => REGION_LABEL[x]), ...r.exerciseIds.map((x) => getExercise(x)?.name ?? x)].join(', ')}</p>
                <p className="text-[12px] text-text-3">{r.origin === 'clinician' ? 'From a clinician' : 'Self-set'} · since {formatLocalDate(r.startsOn)}{r.reviewOn ? ` · review ${formatLocalDate(r.reviewOn)}` : ''}</p>
                {r.note ? <p className="mt-1 text-[13px] text-text-2">{r.note}</p> : null}
              </div>
              <Button size="sm" variant="ghost" onClick={() => void attempt(() => removeRestriction(ctx(), r.id).then(() => () => restoreRestriction(ctx(), r.id)), 'Restriction removed.')}>Remove</Button>
            </div>
          </Card>
        ))}
      </div>
      <div className="mt-4"><Button variant="secondary" block icon="plus" onClick={() => {
        ask(null)
        setError(null)
        setOpen(true)
      }}>Add restriction</Button></div>

      <Sheet open={open} onClose={() => setOpen(false)} title="New restriction" size="tall" footer={<Button variant="primary" block size="lg" loading={busy} onClick={() => void save()}>Save restriction</Button>}>
        <div className="space-y-4 pb-2" ref={area}>
          <Segmented label="Source" value={origin} onChange={setOrigin} options={[{ value: 'clinician', label: 'From a clinician' }, { value: 'self', label: 'Self-set' }]} />
          <Field label="Rule">
            <Segmented size="sm" label="Rule" value={rule} onChange={setRule} options={[{ value: 'avoid', label: 'Avoid' }, { value: 'no-progression', label: 'No increases' }, { value: 'max-load', label: 'Max load' }]} />
          </Field>
          <fieldset data-field="where">
            <legend className="mb-2 text-[14px] font-semibold">Areas</legend>
            {asked === 'where' && !regions.length && !exerciseIds.length ? <p role="alert" className="mb-2 text-[13px] font-medium text-bad">Choose at least one area, or an exercise below.</p> : null}
            <div className="flex flex-wrap gap-1.5">
              {REGION_IDS.map((r) => (
                <button key={r} type="button" aria-pressed={regions.includes(r)} onClick={() => setRegions(regions.includes(r) ? regions.filter((x) => x !== r) : [...regions, r])} className={cx('min-h-11 rounded-full border px-3 text-[13px] font-semibold', regions.includes(r) ? 'border-text bg-text text-bg' : 'border-line text-text-2')}>{REGION_LABEL[r]}</button>
              ))}
            </div>
          </fieldset>
          <div>
            <p className="mb-2 text-[14px] font-semibold">Exercises</p>
            <div className="flex flex-wrap gap-1.5">
              {exerciseIds.map((id) => (
                <button key={id} type="button" onClick={() => setExerciseIds(exerciseIds.filter((x) => x !== id))} className="min-h-11 rounded-full border border-text bg-text px-3 text-[13px] font-semibold text-bg" aria-label={`Remove ${getExercise(id)?.name}`}>{getExercise(id)?.name} ×</button>
              ))}
              <Button size="sm" variant="secondary" icon="plus" onClick={() => setPicking(true)}>Exercise</Button>
            </div>
          </div>
          {rule === 'max-load' ? (
            <Field name="max" label={`Maximum load (${unit})`} htmlFor="rs-max" error={asked === 'max' && !limit ? 'Enter the most you may lift.' : undefined}><TextInput id="rs-max" inputMode="decimal" value={maxLoad} onChange={(e) => setMaxLoad(e.target.value)} /></Field>
          ) : null}
          <Field name="weeks" label="Review in (weeks, optional)" htmlFor="rs-weeks" error={asked === 'weeks' && weeks.trim() && !inWeeks ? 'Enter a number of weeks, or leave it empty.' : undefined}><TextInput id="rs-weeks" inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value)} /></Field>
          <Field label="Note (optional)" htmlFor="rs-note"><TextInput id="rs-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
          {error ? <Banner tone="bad" role="alert">{error}</Banner> : null}
        </div>
      </Sheet>
      <Sheet open={picking} onClose={() => setPicking(false)} title="Choose exercise" size="full">
        <ExerciseBrowser actionLabel="Add" onSelect={(e) => { setExerciseIds([...new Set([...exerciseIds, e.id])]); setPicking(false) }} />
      </Sheet>
    </SettingsPage>
  )
}
