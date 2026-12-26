import { useSetting } from '../../app/db-context'
import { wakeLockSupported } from '../../app/useWakeLock'
import { SETTINGS } from '../../data/settings'
import { Card, SectionTitle, Segmented, Toggle } from '../../ui/primitives'
import { SettingsPage } from './SettingsPage'

export function SettingsDisplay() {
  const [theme, setTheme] = useSetting(SETTINGS.theme)
  const [motion, setMotion] = useSetting(SETTINGS.reducedMotion)
  const [oneHand, setOneHand] = useSetting(SETTINGS.oneHand)
  const [sound, setSound] = useSetting(SETTINGS.timerSound)
  const [haptics, setHaptics] = useSetting(SETTINGS.timerHaptics)
  const [lead, setLead] = useSetting(SETTINGS.holdLead)
  const [wake, setWake] = useSetting(SETTINGS.wakeLock)
  const vibrationSupported = typeof navigator !== 'undefined' && 'vibrate' in navigator
  const wakeSupported = wakeLockSupported()
  return (
    <SettingsPage title="Display & timer">
      <SectionTitle>Appearance</SectionTitle>
      <Card className="space-y-4">
        <Segmented
          label="Theme"
          value={theme}
          onChange={(v) => void setTheme(v)}
          options={[
            { value: 'system', label: 'System' },
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
          ]}
        />
        <Toggle
          label="Reduce motion"
          description="Turns off animations even if your device allows them."
          checked={motion === 'reduce'}
          onChange={(v) => void setMotion(v ? 'reduce' : 'system')}
        />
        <Toggle
          label="One-hand layout"
          description="Keeps weight and reps low on tall screens, next to your thumb."
          checked={oneHand}
          onChange={(v) => void setOneHand(v)}
        />
      </Card>
      <SectionTitle>Timers</SectionTitle>
      <Card className="space-y-2">
        <Toggle
          label="Sound when rest ends"
          description="Also counts you into a hold. Plays only while APEX is open and the device allows audio."
          checked={sound}
          onChange={(v) => void setSound(v)}
        />
        <Toggle
          label="Vibrate when rest ends"
          description={
            vibrationSupported
              ? 'Where the device supports it.'
              : 'Not supported on this device (iPhone browsers do not allow vibration).'
          }
          checked={haptics && vibrationSupported}
          disabled={!vibrationSupported}
          onChange={(v) => void setHaptics(v)}
        />
        <Toggle
          label="Count down before a hold"
          description="Five seconds to get into position before the clock starts. “Start now” skips it."
          checked={lead}
          onChange={(v) => void setLead(v)}
        />
        <Toggle
          label="Keep the screen on during workouts"
          description={
            wakeSupported
              ? 'While a workout is open. The device may still dim or sleep (for example in low-power mode).'
              : 'Not available in this browser.'
          }
          checked={wake && wakeSupported}
          disabled={!wakeSupported}
          onChange={(v) => void setWake(v)}
        />
        <p className="pt-1 text-[13px] text-text-2">
          Browsers pause background tabs, so alerts may not fire while the screen is locked. The
          timer itself is deadline-based and stays correct when you return. Rest is a guide — always
          use your judgment.
        </p>
      </Card>
    </SettingsPage>
  )
}
