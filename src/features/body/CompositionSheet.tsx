import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import { addBodyComp, deleteBodyComp } from '../../data/repositories/body'
import type { BodyComp } from '../../data/records'
import { LIMITS } from '../../domain/body/composition'
import type { MassUnit } from '../../domain/units/mass'
import { numberChars, parseNumber } from '../../domain/units/number'
import { Button } from '../../ui/Button'
import { Field, Select, TextInput } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { useAsk } from '../../ui/useAsk'
import { useOnOpen } from '../../ui/useOnOpen'
import { METHOD_LABEL } from './FfmiCalculator'

/** Log a body-composition reading. Weight and muscle mass are optional. */
export function CompositionSheet({ open, onClose, unit, defaultMethod }: { open: boolean; onClose: () => void; unit: MassUnit; defaultMethod: BodyComp['method'] }) {
  const { ctx } = useDb()
  const toast = useToast()
  const [bf, setBf] = useState('')
  const [method, setMethod] = useState<BodyComp['method']>(defaultMethod)
  const [weight, setWeight] = useState('')
  const [muscle, setMuscle] = useState('')
  const [note, setNote] = useState('')
  const { area, asked, ask } = useAsk<'bf' | 'weight' | 'muscle'>()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useOnOpen(open, () => {
    setBf('')
    setMethod(defaultMethod)
    setWeight('')
    setMuscle('')
    setNote('')
    ask(null)
    setError(null)
  })
  const b = parseNumber(bf)
  const w = parseNumber(weight)
  const m = parseNumber(muscle)
  const outside = b === null || b < LIMITS.bodyFatPct.min || b > LIMITS.bodyFatPct.max

  async function save() {
    ask(null)
    setError(null)
    if (outside) return ask('bf')
    if (weight && w === null) return ask('weight')
    if (muscle && m === null) return ask('muscle')
    setBusy(true)
    try {
      const entry = await addBodyComp(ctx(), {
        bodyFatPct: b,
        method,
        weight: w !== null ? { value: w, unit } : null,
        muscle: m !== null ? { value: m, unit } : null,
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      toast({ message: 'Body composition saved.', tone: 'good', action: { label: 'Undo', run: () => deleteBodyComp(ctx(), entry.id) } })
      onClose()
    } catch (e) {
      setError(e instanceof RepoError ? e.userMessage : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Log body composition" size="tall" footer={<Button variant="primary" block size="lg" loading={busy} onClick={() => void save()}>Save measurement</Button>}>
      <div className="space-y-4 pb-2" ref={area}>
        <div className="grid grid-cols-2 gap-3">
          <Field name="bf" label="Body fat (%)" htmlFor="bc-bf" error={asked === 'bf' && outside ? `Enter ${LIMITS.bodyFatPct.min} to ${LIMITS.bodyFatPct.max}%.` : undefined}>
            <TextInput id="bc-bf" inputMode="decimal" value={bf} onChange={(e) => setBf(numberChars(e.target.value, 4))} placeholder="15.0" />
          </Field>
          <Field label="Method" htmlFor="bc-method">
            <Select id="bc-method" value={method} onChange={(e) => setMethod(e.target.value as BodyComp['method'])}>
              {(Object.keys(METHOD_LABEL) as BodyComp['method'][]).map((k) => <option key={k} value={k}>{METHOD_LABEL[k]}</option>)}
            </Select>
          </Field>
        </div>
        <Field name="weight" label={`Weight at measurement (${unit}, optional)`} error={asked === 'weight' && weight && w === null ? 'Enter a weight, or leave it empty.' : undefined} hint="Leave empty to use your nearest weigh-in (within 3 days)." htmlFor="bc-w">
          <TextInput id="bc-w" inputMode="decimal" value={weight} onChange={(e) => setWeight(numberChars(e.target.value, 6))} />
        </Field>
        <Field name="muscle" label={`Skeletal muscle mass (${unit}, optional)`} error={asked === 'muscle' && muscle && m === null ? 'Enter a weight, or leave it empty.' : undefined} hint="Only if your scan or scale reports it. It's a different number from lean mass." htmlFor="bc-m">
          <TextInput id="bc-m" inputMode="decimal" value={muscle} onChange={(e) => setMuscle(numberChars(e.target.value, 6))} />
        </Field>
        <Field label="Note (optional)" htmlFor="bc-note">
          <TextInput id="bc-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {error ? <p className="text-[14px] font-medium text-bad" role="alert">{error}</p> : null}
      </div>
    </Sheet>
  )
}
