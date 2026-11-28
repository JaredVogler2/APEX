import { useState } from 'react'
import { back, navigate } from '../../app/router'
import { Button } from '../../ui/Button'
import { PageHeader } from '../../ui/primitives'
import { BackButton } from '../settings/SettingsPage'
import { CustomExerciseEditor } from './CustomExerciseEditor'
import { ExerciseBrowser } from './ExerciseBrowser'

export function ExercisesScreen() {
  const [creating, setCreating] = useState(false)
  return (
    <div className="mx-auto max-w-xl px-4 pb-10">
      <PageHeader
        title="Exercises"
        back={<BackButton label="Train" onClick={() => back({ name: 'train' })} />}
        actions={
          <Button size="sm" variant="secondary" icon="plus" onClick={() => setCreating(true)}>
            Custom
          </Button>
        }
      />
      <ExerciseBrowser onSelect={(e) => navigate({ name: 'exercise', id: e.id })} />
      <CustomExerciseEditor open={creating} onClose={() => setCreating(false)} mode="create" />
    </div>
  )
}
