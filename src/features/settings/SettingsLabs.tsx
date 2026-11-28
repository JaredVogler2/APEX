import { navigate } from '../../app/router'
import { useFlag } from '../../app/useFlag'
import { Button } from '../../ui/Button'
import { Card, Toggle } from '../../ui/primitives'
import { speechRecognizer } from '../session/SetEntrySheet'
import { SettingsPage } from './SettingsPage'

/** Optional features still being validated. Off by default; training never depends on them. */
export function SettingsLabs() {
  const [lab, setLab] = useFlag('lab')
  const [voice, setVoice] = useFlag('voice')
  const [bodyImport, setBodyImport] = useFlag('bodyImport')
  const speech = speechRecognizer() !== null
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
      <Card className="mt-3 space-y-2">
        <Toggle
          checked={voice}
          onChange={(v) => void setVoice(v)}
          label="Type or say a set"
          description="During a workout, describe a set in plain words — “245 for 5, one left”. You always see a preview and confirm before anything is logged."
        />
        <p className="text-[13px] text-text-2" data-testid="voice-capability">
          {speech
            ? 'Voice works in this browser through its own speech service (in some browsers the audio is processed on the company’s servers); you are asked before first use.'
            : 'This browser has no speech recognition, so only typing is offered.'}
        </p>
      </Card>
      <Card className="mt-3">
        <Toggle
          checked={bodyImport}
          onChange={(v) => void setBodyImport(v)}
          label="Import body weight from a file"
          description="Add past weigh-ins from a CSV file or an Apple Health export you choose. Checked and de-duplicated, with a preview before anything is added. Manual entry stays available."
        />
      </Card>
    </SettingsPage>
  )
}
