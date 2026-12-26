import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import { addSymptom, NO_RED_FLAGS } from '../../data/repositories/symptoms'
import type { RedFlags, Symptom } from '../../data/records'
import { REGION_IDS, REGION_LABEL, type RegionId } from '../../domain/body/regions'
import { classifySymptom } from '../../domain/resilience/safety'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Banner, Field, Select, TextInput } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { Stepper } from '../../ui/Stepper'
import { useToast } from '../../ui/Toast'
import { useAsk } from '../../ui/useAsk'
import { useOnOpen } from '../../ui/useOnOpen'

const FLAGS: { key: keyof RedFlags; label: string }[] = [
  { key: 'suddenPop', label: 'A sudden pop or snap' },
  { key: 'severeWeakness', label: 'Sudden major weakness' },
  { key: 'lossOfFunction', label: "Can't use it normally" },
  { key: 'numbness', label: 'Numbness or tingling' },
  { key: 'rapidSwelling', label: 'Rapid swelling or bruising' },
  { key: 'worsening', label: 'Getting worse each workout' },
  { key: 'systemic', label: 'Chest pain, fainting or trouble breathing' },
]

/**
 * Optional, privacy-sensitive symptom check-in. Saved locally only. Red flags route to stop / urgent
 * guidance immediately; nothing here is a diagnosis.
 */
export function CheckinSheet({
  open,
  onClose,
  region: initialRegion,
  phase = 'general',
  sessionId = null,
  exerciseId = null,
}: {
  open: boolean
  onClose: () => void
  region?: RegionId | null
  phase?: Symptom['phase']
  sessionId?: string | null
  exerciseId?: string | null
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const [region, setRegion] = useState<RegionId | ''>(initialRegion ?? '')
  const [pain, setPain] = useState<number | null>(0)
  const [quality, setQuality] = useState<Symptom['quality']>(null)
  const [stiff, setStiff] = useState<number | null>(null)
  const [flags, setFlags] = useState<RedFlags>(NO_RED_FLAGS)
  const [note, setNote] = useState('')
  const [result, setResult] = useState<ReturnType<typeof classifySymptom> | null>(null)
  const [busy, setBusy] = useState(false)
  const { area, asked, ask } = useAsk<'region' | 'pain'>()
  useOnOpen(open, () => {
    ask(null)
    setRegion(initialRegion ?? '')
    setPain(0)
    setQuality(null)
    setStiff(null)
    setFlags(NO_RED_FLAGS)
    setNote('')
    setResult(null)
  })

  async function save() {
    if (!region) return ask('region')
    if (pain === null) return ask('pain')
    setBusy(true)
    try {
      const rec = await addSymptom(ctx(), { phase, region, side: null, pain, quality, morningStiffnessMin: stiff, redFlags: flags, sessionId, exerciseId, ...(note.trim() ? { note: note.trim() } : {}) })
      const lvl = classifySymptom(rec)
      if (lvl === 'stop' || lvl === 'urgent') setResult(lvl)
      else {
        toast({ message: lvl === 'caution' ? 'Saved. Loads for this area are on hold until it settles.' : 'Check-in saved.', tone: lvl === 'caution' ? 'warn' : 'good' })
        onClose()
      }
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save.', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }

  if (result) {
    return (
      <Sheet open={open} onClose={onClose} title={result === 'urgent' ? 'Get help now' : 'Stop loading this area'}>
        <div className="space-y-3 pb-2" role="alert">
          {result === 'urgent' ? (
            <Banner tone="bad" title="This needs urgent medical attention">
              Stop training. For chest pain, fainting or trouble breathing, call your local emergency number now. For a pop with weakness or loss of function, get urgent care today.
            </Banner>
          ) : (
            <Banner tone="bad" title={`Exercises loading the ${region ? REGION_LABEL[region as RegionId].toLowerCase() : 'area'} are paused`}>
              Sharp, sudden or worsening pain, a pop, weakness or numbness should be checked by a clinician before you load it again. APEX can't diagnose what's happening.
            </Banner>
          )}
          <p className="text-[14px] text-text-2">Plans will skip affected exercises. When it has settled, log a calm check-in (pain 0–2, no warning signs) to lift the pause, and add any restrictions your clinician gives you.</p>
          <Button variant="primary" block onClick={onClose}>Understood</Button>
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet open={open} onClose={onClose} title="How does it feel?" size="tall" footer={<Button variant="primary" block size="lg" loading={busy} onClick={() => void save()}>Save check-in</Button>}>
      <div className="space-y-5 pb-2" ref={area}>
        <p className="text-[13px] text-text-2">Optional and private: stays on this device. Used only to adjust loading conservatively.</p>
        <Field name="region" label="Area" htmlFor="ci-region" error={asked === 'region' && !region ? 'Choose the area.' : undefined}>
          <Select id="ci-region" value={region} onChange={(e) => setRegion(e.target.value as RegionId)}>
            <option value="">Choose area…</option>
            {REGION_IDS.map((r) => <option key={r} value={r}>{REGION_LABEL[r]}</option>)}
          </Select>
        </Field>
        <Field name="pain" label="Pain right now (0 = none, 10 = worst)" error={asked === 'pain' && pain === null ? 'Enter 0 to 10.' : undefined}>
          <Stepper value={pain} onChange={setPain} step={1} min={0} max={10} label="Pain" decimals={0} size="md" testId="pain-stepper" allowNull />
        </Field>
        <fieldset>
          <legend className="mb-2 text-[14px] font-semibold">What is it like? (optional)</legend>
          <div className="flex flex-wrap gap-1.5">
            {(['ache', 'stiffness', 'sharp', 'burning', 'tingling', 'other'] as const).map((q) => (
              <button key={q} type="button" aria-pressed={quality === q} onClick={() => setQuality(quality === q ? null : q)} className={cx('min-h-11 rounded-full border px-3 text-[14px] font-semibold capitalize', quality === q ? 'border-text bg-text text-bg' : 'border-line text-text-2')}>{q}</button>
            ))}
          </div>
        </fieldset>
        <Field label="Morning stiffness (minutes, optional)">
          <Stepper value={stiff} onChange={setStiff} step={5} min={0} max={240} label="Morning stiffness minutes" decimals={0} size="md" allowNull />
        </Field>
        <fieldset className="rounded-2xl border border-line p-3">
          <legend className="px-1 text-[14px] font-semibold">Any of these?</legend>
          <div className="space-y-2">
            {FLAGS.map((f) => (
              <label key={f.key} className="flex min-h-11 items-center gap-3 text-[15px]">
                <input type="checkbox" className="size-5" checked={flags[f.key]} onChange={(e) => setFlags({ ...flags, [f.key]: e.target.checked })} />
                {f.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Note (optional)" htmlFor="ci-note">
          <TextInput id="ci-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
      </div>
    </Sheet>
  )
}
