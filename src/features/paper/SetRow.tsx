import { matchesPaperMachine } from '../../data/repositories/paperWorkout'
import type { Equipment } from '../../data/records'
import { LOAD_CONVENTION_LABEL } from '../../domain/lifts/comparable'
import type { CatalogExercise } from '../../domain/catalog/types'
import { REGION_IDS, REGION_LABEL } from '../../domain/body/regions'
import { Button, IconButton } from '../../ui/Button'
import { Card, Select, TextInput } from '../../ui/primitives'
import { SET_TYPE_LABEL } from '../session/draft'
import { hasWeight, type Row } from './draft'
import { PhotoView } from './PhotoView'
import codes from './codes.json'

const exerciseLabels = new Map(codes.map((id, i) => [id, String(i + 1).padStart(2, '0')]))
export function SetRow({
  row,
  ex,
  previous,
  index,
  unit,
  exercises,
  equipment,
  canvas,
  patch,
  remove,
  insert,
}: {
  row: Row
  ex?: CatalogExercise
  previous?: CatalogExercise
  index: number
  unit: string
  exercises: CatalogExercise[]
  equipment: Equipment[]
  canvas?: HTMLCanvasElement
  patch: (p: Partial<Row>) => void
  remove: () => void
  insert: () => void
}) {
  const machines =
    ex?.comparability === 'equipment-instance'
      ? equipment.filter((e) => matchesPaperMachine(ex, e))
      : []
  const timed = ex?.tracking === 'time'
  const load = !ex || hasWeight(ex)
  const unilateral = ex?.laterality === 'unilateral'
  const field = (
    name: 'count' | 'load' | 'rir' | 'pain' | 'failed' | 'rpe',
    label: string,
    max: number,
    min = 0,
    step: number | 'any' = 1,
  ) => (
    <label className="min-w-0">
      {label}
      <TextInput
        className="mt-1 px-2"
        type="number"
        inputMode={step === 1 ? 'numeric' : 'decimal'}
        min={min}
        max={max}
        step={step}
        value={row[name]}
        required={name === 'count' || (name === 'load' && load)}
        onChange={(e) => patch({ [name]: e.target.value })}
      />
    </label>
  )
  return (
    <Card className="space-y-2 text-sm font-medium" role="group" aria-label={'Set ' + index}>
      <div className="flex items-center justify-between">
        <h3 className="font-bold text-base">
          Set {index}
          {row.number && <span className="text-sm text-text-2"> · Row {row.number}</span>}
        </h3>
        <div className="flex items-center">
          <Button variant="ghost" size="sm" icon="plus" onClick={insert}>
            Insert below
          </Button>
          <IconButton icon="trash" label={'Remove set ' + index} onClick={remove} />
        </div>
      </div>
      {row.number && canvas && <PhotoView canvas={canvas} row={row.number} />}
      {row.uncertain.length > 0 && (
        <p className="text-warn">Check {row.uncertain.join(', ')} against the photo.</p>
      )}
      <Select
        aria-label="Exercise"
        required
        value={row.exercise}
        onChange={(e) => patch({ exercise: e.target.value, equipmentId: '' })}
      >
        <option value="">Choose exercise</option>
        {index > 1 && (
          <option value="repeat">Same as above{previous ? ' · ' + previous.name : ''}</option>
        )}
        {exercises.map((e) => (
          <option key={e.id} value={e.id}>
            {e.name} · {exerciseLabels.get(e.id) ?? 'Custom'}
          </option>
        ))}
      </Select>
      {ex && (
        <p className="text-text-2">
          {LOAD_CONVENTION_LABEL[ex.loadConvention]}
          {ex.loadConvention === 'bodyweight-plus' ? ' · 0 for body weight only' : ''}
        </p>
      )}
      {(machines.length > 0 || row.equipmentId) && (
        <Select
          aria-label="Machine"
          value={row.equipmentId}
          onChange={(e) => patch({ equipmentId: e.target.value })}
        >
          <option value="">Machine (optional)</option>
          {machines.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </Select>
      )}
      {!load && row.load && (
        <p className="text-warn">
          This exercise takes no weight. Check the exercise or clear the load.
        </p>
      )}
      {timed && row.type === 'warmup' && (
        <p className="text-warn">Holds are saved as timed sets. Check the warm-up mark.</p>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(load || row.load) && field('load', unit ? 'Load (' + unit + ')' : 'Load', 5000, 0, 'any')}
        {ex?.loadConvention === 'band' && (
          <label>
            Band
            <TextInput
              className="mt-1"
              value={row.band}
              maxLength={200}
              onChange={(e) => patch({ band: e.target.value })}
            />
          </label>
        )}
        {field('count', timed ? 'Seconds' : 'Reps', timed ? 3600 : 200, timed ? 1 : 0)}
        {field('rir', 'RIR (reps left)', 10, 0, 0.5)}
        {field('pain', 'Pain (0–10)', 10)}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Select
          required
          aria-label="Set type"
          disabled={timed}
          value={timed ? 'timed' : row.type}
          onChange={(e) => patch({ type: e.target.value })}
        >
          {Object.entries(SET_TYPE_LABEL)
            .filter(([key]) => (key === 'timed') === timed)
            .map(([key, name]) => (
              <option value={key} key={key}>
                {name}
              </option>
            ))}
        </Select>
        <Select
          required
          aria-label="Side"
          value={unilateral && row.side === 'both' ? '' : row.side}
          onChange={(e) => patch({ side: e.target.value })}
        >
          <option value="">Side</option>
          {!unilateral && <option value="both">Both</option>}
          <option value="left">Left</option>
          <option value="right">Right</option>
        </Select>
      </div>
      {(Number(row.pain) > 0 || row.region) && (
        <Select
          aria-label="Pain region"
          value={row.region}
          onChange={(e) => patch({ region: e.target.value })}
        >
          <option value="">Pain region (optional)</option>
          {REGION_IDS.map((r) => (
            <option key={r} value={r}>
              {REGION_LABEL[r]}
            </option>
          ))}
        </Select>
      )}
      <details>
        <summary className="cursor-pointer py-3 text-accent-ink">Notes & effort</summary>
        <div className="mb-2 grid grid-cols-2 gap-2">
          {field('rpe', 'RPE (effort 1–10)', 10, 1, 0.5)}
          {!timed && field('failed', 'Failed reps', 50)}
        </div>
        <TextInput
          aria-label="Set notes"
          placeholder="Set notes"
          value={row.note}
          maxLength={4000}
          onChange={(e) => patch({ note: e.target.value })}
        />
      </details>
    </Card>
  )
}
