import { describe, expect, it } from 'vitest'
import { getExercise } from '../catalog/catalog'
import { isoWeekKey } from '../time/time'
import { targetedDaysPerWeek, targetsTissue, type TargetSet } from './targets'

const set = (exerciseId: string, localDate: string, o: Partial<TargetSet> = {}): TargetSet => ({ exerciseId, localDate, setType: 'working', completed: true, ...o })
const WEEKS = ['2026-11-02', '2026-11-09'].map(isoWeekKey)

describe('targeted tendon work', () => {
  it('counts tendon exercises for the tissues they aim at, not every lift that loads them', () => {
    expect(targetsTissue(getExercise('standing-calf-raise'), 'achilles-tendon')).toBe(false)
    expect(targetsTissue(getExercise('calf-raise-iso'), 'achilles-tendon')).toBe(true)
    expect(targetsTissue(getExercise('back-squat'), 'patellar-tendon')).toBe(false)
    expect(targetsTissue(undefined, 'achilles-tendon')).toBe(false)
  })

  it('counts days, not sets, and only completed work inside the weeks asked about', () => {
    const sets = [
      set('calf-raise-iso', '2026-11-02'),
      set('calf-raise-iso', '2026-11-02'), // same day
      set('calf-raise-iso', '2026-11-05'),
      set('calf-raise-iso', '2026-11-10'),
      set('calf-raise-iso', '2026-11-12', { completed: false }),
      set('calf-raise-iso', '2026-11-13', { setType: 'warmup' }),
      set('calf-raise-iso', '2026-11-17'), // the week after
    ]
    expect(targetedDaysPerWeek(sets, getExercise, 'achilles-tendon', WEEKS)).toBe(1.5)
    expect(targetedDaysPerWeek(sets, getExercise, 'patellar-tendon', WEEKS)).toBe(0)
    expect(targetedDaysPerWeek(sets, getExercise, 'achilles-tendon', [])).toBeNull()
  })
})
