import { useEffect, useState } from 'react'
import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import { addBodyComp } from '../../data/repositories/body'
import type { BodyComp } from '../../data/records'
import { LIMITS } from '../../domain/body/composition'
import type { MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { Field, Select, TextInput } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { METHOD_LABEL } from './FfmiCalculator'

const num = (s: string): number | null => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s))

/** Log a body-composition reading. Weight and muscle mass are optional. */
export function CompositionSheet({ open, onClose, unit, defaultMethod }: { open: boolean; onClose: () => void; unit: MassUnit; defaultMethod: BodyComp['method'] }) {
  const { ctx } = useDb()
  const toast = useToast()
  const [bf, setBf] = useState('')
  const [method, setMethod] = useState<BodyComp['method']>(defaultMethod)
  const [weight, setWeight] = useState('')
  const [muscle, setMuscle] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (open) {
      setBf('')
      setMethod(defaultMethod)
      setWeight('')
      setMuscle('')
      setNote('')
      setError(null)
    }
  }, [open, defaultMethod])

  async function save() {
    const b = num(bf)
    if (b === null || b < LIMITS.bodyFatPct.min || b > LIMITS.bodyFatPct.max) return setError(`Enter body fat between ${LIMITS.bodyFatPct.min} and ${LIMITS.bodyFatPct.max}%.`)
    const w = num(weight)
    const m = num(muscle)
    setBusy(true)
    try {
      await addBodyComp(ctx(), {
        bodyFatPct: b,
        method,
        weight: w !== null ? { value: w, unit } : null,
        muscle: m !== null ? { value: m, unit } : null,
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      toast({ message: 'Body composition saved.', tone: 'good' })
      onClose()
    } catch (e) {
      setError(e instanceof RepoError ? e.userMessage : 'Could not save.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title="Log body composition" size="tall" footer={<Button variant="primary" block size="lg" loading={busy} onClick={() => void save()}>Save measurement</Button>}>
      <div className="space-y-4 pb-2">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Body fat (%)" htmlFor="bc-bf">
            <TextInput id="bc-bf" inputMode="decimal" value={bf} onChange={(e) => setBf(e.target.value.replace(/[^\d.]/g, '').slice(0, 4))} placeholder="15.0" />
          </Field>
          <Field label="Method" htmlFor="bc-method">
            <Select id="bc-method" value={method} onChange={(e) => setMethod(e.target.value as BodyComp['method'])}>
              {(Object.keys(METHOD_LABEL) as BodyComp['method'][]).map((k) => <option key={k} value={k}>{METHOD_LABEL[k]}</option>)}
            </Select>
          </Field>
        </div>
        <Field label={`Weight at measurement (${unit}, optional)`} hint="Leave empty to use your nearest weigh-in (within 3 days)." htmlFor="bc-w">
          <TextInput id="bc-w" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value.replace(/[^\d.]/g, '').slice(0, 6))} />
        </Field>
        <Field label={`Skeletal muscle mass (${unit}, optional)`} hint="Only if your scan or scale reports it. It's a different number from lean mass." htmlFor="bc-m">
          <TextInput id="bc-m" inputMode="decimal" value={muscle} onChange={(e) => setMuscle(e.target.value.replace(/[^\d.]/g, '').slice(0, 6))} />
        </Field>
        <Field label="Note (optional)" htmlFor="bc-note">
          <TextInput id="bc-note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {error ? <p className="text-[14px] font-medium text-bad" role="alert">{error}</p> : null}
      </div>
    </Sheet>
  )
}
