import { describe, expect, it } from 'vitest'
import { seedExercises } from '../../domain/catalog/catalog'
import captions from '../../assets/exercises/captions.json'
import { exerciseArtwork } from './ExerciseTechnique'

describe('exercise artwork', () => {
  it('has an illustration and a technique caption for every built-in exercise', () => {
    const notes = captions as Record<string, string | undefined>
    const missing = seedExercises().filter(
      (exercise) => !exerciseArtwork(exercise.id) || !notes[exercise.id],
    )
    expect(missing.map((exercise) => exercise.id)).toEqual([])
  })
})
