import { useMemo, useState } from 'react'
import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import { addBodyComp, deleteBodyComp } from '../../data/repositories/body'
import { updateProfile } from '../../data/repositories/profile'
import type { BodyComp } from '../../data/records'
import { composition, ffmiContext, navyBodyFatPct, CM_PER_IN } from '../../domain/body/composition'
import { formatMass, fromKg, toKg, type MassUnit } from '../../domain/units/mass'
import { numberChars, parseNumber as num } from '../../domain/units/number'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Card, Field, Segmented, Select, TextInput } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { HeightField } from './HeightField'
import { FfmiGauge } from './FfmiGauge'

export const METHOD_LABEL: Record<BodyComp['method'], string> = {
  dexa: 'DEXA scan',
  'bia-scale': 'Smart scale (BIA)',
  'bia-device': 'BIA device (e.g. InBody)',
  calipers: 'Skinfold calipers',
  tape: 'Tape measure (Navy)',
  'bod-pod': 'Bod Pod / hydrostatic',
  visual: 'Visual estimate',
  other: 'Other',
}

/** FFMI calculator: imperial (ft/in, lb) or metric per the profile; optional Navy tape estimate. */
export function FfmiCalculator({
  unit,
  heightCm,
  latestWeightKg,
  latestBodyFat,
  sex,
}: {
  unit: MassUnit
  heightCm: number | null
  latestWeightKg: number | null
  latestBodyFat: number | null
  sex: 'male' | 'female' | null
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const system = unit === 'lb' ? 'imperial' : 'metric'
  const [height, setHeight] = useState<number | null>(heightCm)
  const [weight, setWeight] = useState(latestWeightKg !== null ? String(Math.round(fromKg(latestWeightKg, unit) * 10) / 10) : '')
  const [bf, setBf] = useState(latestBodyFat !== null ? String(latestBodyFat) : '')
  const [method, setMethod] = useState<BodyComp['method']>('bia-scale')
  const [tape, setTape] = useState(false)
  const [formula, setFormula] = useState<'male' | 'female'>(sex ?? 'male')
  const [neck, setNeck] = useState('')
  const [waist, setWaist] = useState('')
  const [hip, setHip] = useState('')
  const [busy, setBusy] = useState(false)

  const weightKg = num(weight) !== null ? toKg(num(weight)!, unit) : null
  const result = composition({ weightKg, bodyFatPct: num(bf), heightCm: height })
  const toIn = (v: string) => (num(v) === null ? null : system === 'imperial' ? num(v)! : num(v)! / CM_PER_IN)
  const navy = useMemo(
    () =>
      height === null
        ? null
        : navyBodyFatPct({ sex: formula, heightIn: height / CM_PER_IN, neckIn: toIn(neck) ?? 0, waistIn: toIn(waist) ?? 0, hipIn: toIn(hip) }),
    [height, formula, neck, waist, hip], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const lenUnit = system === 'imperial' ? 'in' : 'cm'
  const missing = !result.ok
    ? result.error === 'height'
      ? 'Enter your height.'
      : result.error === 'weight'
        ? 'Enter your body weight.'
        : 'Enter your body-fat percentage (or estimate it below).'
    : null

  async function save() {
    if (!result.ok) return
    setBusy(true)
    try {
      const newHeight = heightCm === null || Math.abs(heightCm - result.value.heightCm) > 0.5
      if (newHeight) await updateProfile(ctx(), { heightCm: Math.round(result.value.heightCm * 10) / 10 })
      const entry = await addBodyComp(ctx(), { bodyFatPct: result.value.bodyFatPct, method, weight: { value: num(weight)!, unit }, muscle: null })
      const undo = async () => {
        await deleteBodyComp(ctx(), entry.id)
        if (newHeight) await updateProfile(ctx(), { heightCm })
      }
      toast({ message: 'Saved to your body-composition tracker.', tone: 'good', action: { label: 'Undo', run: undo } })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save.', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="space-y-4">
      <div>
        <h2 className="text-[18px] font-bold">FFMI calculator</h2>
        <p className="text-[13px] text-text-2">Fat-free mass index: lean mass relative to height. Nothing is saved unless you tap Save.</p>
      </div>
      <HeightField valueCm={height} system={system} onChange={setHeight} />
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Weight (${unit})`} htmlFor="ffmi-w">
          <TextInput id="ffmi-w" inputMode="decimal" value={weight} onChange={(e) => setWeight(numberChars(e.target.value, 6))} placeholder={unit === 'lb' ? '200' : '90'} />
        </Field>
        <Field label="Body fat (%)" htmlFor="ffmi-bf">
          <TextInput id="ffmi-bf" inputMode="decimal" value={bf} onChange={(e) => setBf(numberChars(e.target.value, 4))} placeholder="15" />
        </Field>
      </div>

      <div className="rounded-2xl border border-line">
        <button type="button" aria-expanded={tape} onClick={() => setTape(!tape)} className="flex min-h-11 w-full items-center justify-between px-3 text-left text-[14px] font-semibold">
          Don't know your body fat? Estimate with a tape measure
          <span aria-hidden className={cx('transition-transform', tape && 'rotate-180')}>⌄</span>
        </button>
        {tape ? (
          <div className="space-y-3 border-t border-line p-3">
            {sex === null ? (
              <Segmented label="Formula" size="sm" value={formula} onChange={setFormula} options={[{ value: 'male', label: "Men's" }, { value: 'female', label: "Women's" }]} />
            ) : null}
            <div className="grid grid-cols-3 gap-2">
              <Field label={`Neck (${lenUnit})`} htmlFor="navy-neck">
                <TextInput id="navy-neck" inputMode="decimal" value={neck} onChange={(e) => setNeck(numberChars(e.target.value, 5))} />
              </Field>
              <Field label={`Waist (${lenUnit})`} htmlFor="navy-waist">
                <TextInput id="navy-waist" inputMode="decimal" value={waist} onChange={(e) => setWaist(numberChars(e.target.value, 5))} />
              </Field>
              {formula === 'female' ? (
                <Field label={`Hips (${lenUnit})`} htmlFor="navy-hip">
                  <TextInput id="navy-hip" inputMode="decimal" value={hip} onChange={(e) => setHip(numberChars(e.target.value, 5))} />
                </Field>
              ) : null}
            </div>
            <p className="text-[12px] text-text-3">
              {formula === 'male' ? 'Waist at the navel; neck just below the larynx.' : 'Waist at the narrowest point; hips at the widest; neck just below the larynx.'} U.S. Navy formula — a rough estimate (often ±3–5%).
            </p>
            <div className="flex items-center justify-between gap-2">
              <p className="num text-[15px] font-semibold" aria-live="polite">{navy !== null ? `≈ ${navy}% body fat` : height === null ? 'Enter your height first' : 'Enter measurements'}</p>
              <Button size="sm" variant="secondary" disabled={navy === null} onClick={() => { if (navy !== null) { setBf(String(navy)); setMethod('tape') } }}>Use estimate</Button>
            </div>
          </div>
        ) : null}
      </div>

      <output className="block rounded-2xl border border-[var(--card-border)] bg-surface-2/60 p-4" aria-live="polite">
        {result.ok ? (
          <div className="space-y-3">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[13px] font-semibold text-text-2">Normalized FFMI</p>
                <p className="num text-[44px] font-bold leading-none" data-testid="ffmi-normalized">{result.value.normalizedFfmi.toFixed(1)}</p>
              </div>
              <div className="num text-right text-[13px] text-text-2">
                <p>FFMI <span className="font-semibold text-text">{result.value.ffmi.toFixed(1)}</span></p>
                <p>Lean <span className="font-semibold text-text">{formatMass(result.value.leanKg, unit)}</span></p>
                <p>Fat <span className="font-semibold text-text">{formatMass(result.value.fatKg, unit)}</span></p>
              </div>
            </div>
            <FfmiGauge value={result.value.normalizedFfmi} sex={sex} />
            <p className="text-[13px] text-text-2">{ffmiContext(result.value.normalizedFfmi, sex)}</p>
          </div>
        ) : (
          <p className="text-[14px] text-text-2">{missing}</p>
        )}
      </output>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <Field label="Measured with" htmlFor="ffmi-method">
            <Select id="ffmi-method" value={method} onChange={(e) => setMethod(e.target.value as BodyComp['method'])}>
              {(Object.keys(METHOD_LABEL) as BodyComp['method'][]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
            </Select>
          </Field>
        </div>
        <Button variant="primary" size="lg" disabled={!result.ok} loading={busy} onClick={() => void save()}>Save to tracker</Button>
      </div>
      <p className="text-[12px] text-text-3">
        Normalized FFMI adjusts to a 1.80 m (5′11″) reference height: FFMI + 6.3 × (1.80 − height in m). Fat-free mass includes muscle, water, bone and organs. Body-fat methods differ, so compare entries made the same way.
      </p>
    </Card>
  )
}
