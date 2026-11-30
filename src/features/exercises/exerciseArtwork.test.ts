import { describe, expect, it } from 'vitest'
import { seedExercises } from '../../domain/catalog/catalog'
import captions from '../../assets/exercises/captions.json'
import phases from '../../assets/exercises/phases.json'
import { exerciseArtwork } from './ExerciseTechnique'

describe('exercise artwork', () => {
  it('has artwork and a technique caption for every built-in exercise', () => {
    const notes = captions as Record<string, string | undefined>
    const missing = seedExercises().filter(
      (exercise) => !exerciseArtwork(exercise.id) || !notes[exercise.id],
    )
    expect(missing.map((exercise) => exercise.id)).toEqual([])
  })

  it('has distinct position illustrations and captions for competition and support lifts', () => {
    expect(Object.keys(phases)).toEqual([
      'back-squat',
      'bench-press',
      'deadlift',
      'hip-thrust',
      'pallof-press',
    ])
    for (const [id, phase] of Object.entries(phases)) {
      expect(phase.caption).toBeTruthy()
      expect(phase.alternate).not.toBe(phase.main)
      expect(exerciseArtwork(`${id}-alternate`)).toBeTruthy()
      expect(exerciseArtwork(`${id}-alternate`)).not.toBe(exerciseArtwork(id))
    }
  })
})
