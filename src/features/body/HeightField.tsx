import { useEffect, useId, useRef, useState } from 'react'
import { cmToFtIn, ftInToCm, LIMITS } from '../../domain/body/composition'
import { TextInput } from '../../ui/primitives'

/**
 * Height entry: feet + inches for imperial users, centimetres for metric. Reports a value in cm
 * (or null when empty/invalid) on every change; keeps the user's text while they type.
 */
export function HeightField({
  valueCm,
  system,
  onChange,
  label = 'Height',
}: {
  valueCm: number | null
  system: 'imperial' | 'metric'
  onChange: (cm: number | null) => void
  label?: string
}) {
  const id = useId()
  const fromCm = (cm: number | null) => {
    if (cm === null) return { ft: '', inch: '', cm: '' }
    const { ft, inch } = cmToFtIn(cm)
    return { ft: String(ft), inch: String(inch), cm: String(Math.round(cm)) }
  }
  const [text, setText] = useState(() => fromCm(valueCm))
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLFieldSetElement>(null)
  // Follow external changes (e.g. the profile loads) without clobbering what is being typed.
  useEffect(() => {
    if (box.current?.contains(document.activeElement)) return
    const parsed = parse(text, system)
    if (valueCm !== null && parsed !== null && Math.abs(parsed - valueCm) < 0.6) return
    if (valueCm === null && parsed === null) return
    setText(fromCm(valueCm))
  }, [valueCm, system]) // eslint-disable-line react-hooks/exhaustive-deps

  const update = (next: typeof text) => {
    setText(next)
    const cm = parse(next, system)
    const empty = system === 'imperial' ? next.ft === '' && next.inch === '' : next.cm === ''
    setError(cm === null && !empty ? `Enter a height between ${system === 'imperial' ? '4′0″ and 7′6″' : `${LIMITS.heightCm.min} and ${LIMITS.heightCm.max} cm`}.` : null)
    onChange(cm)
  }

  return (
    <fieldset ref={box} className="min-w-0">
      <legend className="mb-1.5 text-[14px] font-semibold text-text">{label}</legend>
      {system === 'imperial' ? (
        <div className="flex items-center gap-2">
          <label htmlFor={`${id}-ft`} className="sr-only">Feet</label>
          <TextInput id={`${id}-ft`} inputMode="numeric" value={text.ft} onChange={(e) => update({ ...text, ft: e.target.value.replace(/[^\d]/g, '').slice(0, 1) })} placeholder="5" className="w-20 text-center" aria-describedby={`${id}-u1`} />
          <span id={`${id}-u1`} className="text-[15px] text-text-2">ft</span>
          <label htmlFor={`${id}-in`} className="sr-only">Inches</label>
          <TextInput id={`${id}-in`} inputMode="decimal" value={text.inch} onChange={(e) => update({ ...text, inch: e.target.value.replace(/[^\d.]/g, '').slice(0, 4) })} placeholder="11" className="w-20 text-center" aria-describedby={`${id}-u2`} />
          <span id={`${id}-u2`} className="text-[15px] text-text-2">in</span>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <label htmlFor={`${id}-cm`} className="sr-only">Centimetres</label>
          <TextInput id={`${id}-cm`} inputMode="decimal" value={text.cm} onChange={(e) => update({ ...text, cm: e.target.value.replace(/[^\d.]/g, '').slice(0, 5) })} placeholder="180" className="w-28 text-center" />
          <span className="text-[15px] text-text-2">cm</span>
        </div>
      )}
      {error ? <p className="mt-1 text-[13px] font-medium text-bad" role="alert">{error}</p> : null}
    </fieldset>
  )
}

function parse(t: { ft: string; inch: string; cm: string }, system: 'imperial' | 'metric'): number | null {
  if (system === 'metric') {
    const cm = Number(t.cm)
    return t.cm !== '' && Number.isFinite(cm) && cm >= LIMITS.heightCm.min && cm <= LIMITS.heightCm.max ? cm : null
  }
  if (t.ft === '') return null
  const ft = Number(t.ft)
  const inch = t.inch === '' ? 0 : Number(t.inch)
  if (!Number.isFinite(ft) || !Number.isFinite(inch) || inch < 0 || inch >= 12) return null
  const cm = ftInToCm(ft, inch)
  return cm >= LIMITS.heightCm.min && cm <= LIMITS.heightCm.max ? cm : null
}
