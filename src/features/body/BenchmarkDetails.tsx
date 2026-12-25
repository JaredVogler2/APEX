import { useId, useState } from 'react'
import { getExercise } from '../../domain/catalog/catalog'
import type { BenchmarkComparison } from '../../domain/strength/benchmarks'
import { LOAD_CONVENTION_LABEL, parseComparableKey } from '../../domain/lifts/comparable'
import { fromKg, toKg, type MassUnit } from '../../domain/units/mass'
import { numberChars, parseNumber } from '../../domain/units/number'
import { Button } from '../../ui/Button'
import { selectAll } from '../../ui/selectAll'

export function benchmarkLabel(row: BenchmarkComparison): string {
  const ex = getExercise(row.exerciseId)
  const { standard, equipmentId } = parseComparableKey(row.key)
  return [
    `${ex?.name ?? row.exerciseId} · ${row.reps} reps`,
    ex ? LOAD_CONVENTION_LABEL[ex.loadConvention] : null,
    row.side === 'both' ? null : `${row.side} side`,
    standard,
    equipmentId,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function benchmarkResult(row: BenchmarkComparison, unit: MassUnit): string {
  const mass = (kg: number) => `${Number(fromKg(kg, unit).toFixed(2))} ${unit}`
  const current = `${mass(row.recentKg)} × ${row.reps}`
  if (row.targetKg === null) return `${current} · no benchmark yet`
  return `${current} · ${row.below ? 'Below benchmark' : 'Benchmark met'} (${mass(row.targetKg)} × ${row.reps}, ${row.personalTarget === undefined ? 'earlier best' : 'your target'})`
}

export function BenchmarkDetails({
  rows,
  preferred,
  unit,
  onSave,
}: {
  rows: BenchmarkComparison[]
  preferred?: BenchmarkComparison
  unit: MassUnit
  onSave: (id: string, kg: number | null) => Promise<void>
}) {
  const id = useId()
  const [selected, setSelected] = useState(preferred?.id ?? rows[0]?.id)
  const [value, setValue] = useState('')
  const [error, setError] = useState(false)
  const row = rows.find((item) => item.id === selected)
  const kg = toKg(parseNumber(value) ?? 0, unit)
  const valid = kg > 0 && kg <= 5000

  async function save(target: number | null) {
    if (!row) return
    setError(false)
    try {
      await onSave(row.id, target)
      setValue('')
    } catch {
      setError(true)
    }
  }

  return (
    <section className="mt-4 space-y-2 border-t border-line pt-3">
      <h3 className="text-[15px] font-semibold">Strength evidence</h3>
      {row ? (
        <>
          <label htmlFor={id} className="block text-[13px] font-semibold">
            Logged exercise and setup
          </label>
          <select
            id={id}
            className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-surface-2 px-2"
            value={row.id}
            onChange={(event) => {
              setSelected(event.target.value)
              setValue('')
              setError(false)
            }}
          >
            {rows.map((item) => (
              <option key={item.id} value={item.id}>
                {benchmarkLabel(item)}
              </option>
            ))}
          </select>
          <p className="break-words text-[14px] text-text-2">{benchmarkResult(row, unit)}</p>
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (valid) void save(kg)
            }}
          >
            <label htmlFor={`${id}-target`} className="block text-[13px] font-semibold">
              Target load ({unit}) for {row.reps} reps
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id={`${id}-target`}
                inputMode="decimal"
                autoComplete="off"
                onFocus={selectAll}
                className="min-h-11 w-24 rounded-xl border border-line bg-surface-2 px-2"
                value={value}
                onChange={(event) => setValue(numberChars(event.target.value, 8))}
              />
              <Button type="submit" disabled={!valid}>
                Save target
              </Button>
            </div>
          </form>
          {row.personalTarget !== undefined ? (
            <Button size="sm" variant="ghost" onClick={() => void save(null)}>
              Remove target
            </Button>
          ) : null}
          {error ? (
            <p role="alert" className="text-bad">
              Could not save the target.
            </p>
          ) : null}
          <p className="text-[12px] text-text-3">
            Best set in the last 28 days. The default benchmark is your best matching set from the
            previous 56 days.
          </p>
        </>
      ) : (
        <p className="text-[14px] text-text-2">
          Log a completed working set with weight and reps to add a strength benchmark.
        </p>
      )}
    </section>
  )
}
