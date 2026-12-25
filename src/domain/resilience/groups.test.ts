import { describe, expect, it } from 'vitest'
import type { TissueId } from '../body/regions'
import type { ExposureStatus, TissueExposure } from './exposure'
import { areaStatusLabel, summarizeAreas } from './groups'
import { evaluateSafety } from './safety'

const calm = evaluateSafety([], [], '2026-11-30')
const tissue = (id: TissueId, status: ExposureStatus, units: number, daysSince: number): [TissueId, TissueExposure] => [
  id,
  { tissue: id, weeks: [], thisWeek: null, recent7Units: units, recent7TargetedUnits: 0, baselineUnits: 2, ratio: null, last: { localDate: '2026-11-20', exerciseId: 'bench-press', setId: 's' }, daysSince, status, targetedRecent: false },
]
const area = (id: string, ...members: [TissueId, TissueExposure][]) => summarizeAreas(new Map(members), calm).find((a) => a.group.id === id)!

describe('tendon areas', () => {
  it('an area has a gap only when all of its tendons do; the idle ones are named', () => {
    const elbow = area('elbow', tissue('distal-triceps', 'in-range', 4, 3), tissue('distal-biceps', 'gap', 0, 20))
    expect(elbow.status).toEqual({ kind: 'exposure', status: 'in-range' })
    expect(elbow.idle).toEqual(['distal-biceps'])
    const idle = area('elbow', tissue('distal-triceps', 'gap', 0, 15), tissue('distal-biceps', 'gap', 0, 20))
    expect(idle.status).toEqual({ kind: 'exposure', status: 'gap' })
    expect(idle.idle).toEqual([])
    expect(idle.daysSince).toBe(15)
  })

  it('a sharp increase or less than usual in one tendon still marks the area', () => {
    expect(area('knee', tissue('patellar-tendon', 'spike', 9, 1), tissue('quadriceps-tendon', 'in-range', 3, 1)).status).toMatchObject({ status: 'spike' })
    expect(area('knee', tissue('patellar-tendon', 'below', 0, 9), tissue('quadriceps-tendon', 'in-range', 0, 9)).status).toMatchObject({ status: 'below' })
  })

  it('an area without work this week never reads as in its usual range', () => {
    const calves = area('achilles', tissue('achilles-tendon', 'in-range', 0, 9))
    expect(calves.status).toEqual({ kind: 'exposure', status: 'quiet' })
    expect(areaStatusLabel(calves.status).text).toBe('Not this week')
    expect(area('achilles').status).toEqual({ kind: 'exposure', status: 'no-data' })
  })
})
