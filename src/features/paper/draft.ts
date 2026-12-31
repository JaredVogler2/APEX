import type { SetType, Side } from '../../data/records'
import type { PaperSet } from '../../data/repositories/paperWorkout'
import { offeredExercise } from '../../domain/catalog/catalog'
import type { CatalogExercise } from '../../domain/catalog/types'
import { newId } from '../../domain/ids/ids'
import type { Photo } from './photo'
import codes from './codes.json'

export type Row = ReturnType<typeof draftRow>

export function draftRow(scan?: Photo['rows'][number], repeat = false) {
  const id = scan?.code ? codes[Number(scan.code) - 1] : undefined
  return {
    key: newId(),
    number: scan?.number,
    uncertain: scan?.uncertain ?? [],
    exercise: scan?.code ? (id && offeredExercise(id) ? id : '') : repeat ? 'repeat' : '',
    load: scan?.load ?? '',
    count: scan?.count ?? '',
    rir: scan?.rir ?? '',
    pain: scan?.pain ?? '',
    side: scan?.left ? (scan.right ? '' : 'left') : scan?.right ? 'right' : 'both',
    type: scan?.warmup ? 'warmup' : 'working',
    failed: '',
    rpe: '',
    band: '',
    equipmentId: '',
    region: '',
    note: '',
  }
}

export function resolveRows(rows: Row[]) {
  let id = ''
  return rows.map((row) => {
    if (row.exercise !== 'repeat') id = row.exercise
    return { row, ex: offeredExercise(id) }
  })
}

export const hasWeight = (ex: CatalogExercise) => !['none', 'band'].includes(ex.loadConvention)
const optional = (s: string) => (s === '' ? null : Number(s))

export function toSet(row: Row, ex: CatalogExercise): PaperSet {
  const timed = ex.tracking === 'time'
  return {
    exerciseId: ex.id,
    equipmentId: row.equipmentId || null,
    setType: timed ? 'timed' : (row.type as SetType),
    side: row.side as Side,
    load: optional(row.load),
    reps: timed ? null : optional(row.count),
    durationSec: timed ? optional(row.count) : null,
    rir: optional(row.rir),
    painScore: optional(row.pain),
    painRegion: (row.region || null) as PaperSet['painRegion'],
    rpe: optional(row.rpe),
    failedReps: timed ? null : optional(row.failed),
    bandLabel: row.band,
    note: row.note,
  }
}
