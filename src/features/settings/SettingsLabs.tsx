import { navigate } from '../../app/router'
import { useFlag } from '../../app/useFlag'
import { Button } from '../../ui/Button'
import { Card, Toggle } from '../../ui/primitives'
import { SettingsPage } from './SettingsPage'

/** Optional features still being validated. Off by default; training never depends on them. */
export function SettingsLabs() {
  const [lab, setLab] = useFlag('lab')
  return (
    <SettingsPage
      title="Labs"
      subtitle="Optional features still being validated. Off by default; nothing here is needed to train."
    >
      <Card className="space-y-3">
        <Toggle
          checked={lab}
          onChange={(v) => void setLab(v)}
          label="Strength lab"
          description="Run small, safe experiments on your own training, see exploratory exercise links and compare plans. Results are evidence, not proof. Everything stays on this device."
        />
        {lab ? (
          <Button
            size="sm"
            variant="secondary"
            iconRight="chevronRight"
            onClick={() => navigate({ name: 'lab' })}
          >
            Open Strength lab
          </Button>
        ) : null}
      </Card>
    </SettingsPage>
  )
}
