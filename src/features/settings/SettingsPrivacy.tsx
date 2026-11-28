import { Card, SectionTitle } from '../../ui/primitives'
import { Icon, type IconName } from '../../ui/Icon'
import { SettingsPage } from './SettingsPage'
import type { ReactNode } from 'react'

function Point({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 text-text-2">
        <Icon name={icon} size={20} />
      </span>
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-[15px] text-text-2">{children}</p>
      </div>
    </div>
  )
}

export function SettingsPrivacy() {
  return (
    <SettingsPage title="Privacy & safety">
      <SectionTitle>Your data</SectionTitle>
      <Card className="space-y-4">
        <Point icon="database" title="Stored only in this browser">
          Workouts, body weight, symptoms and coach chats are saved in this browser's storage on
          this device. The website hosting APEX only serves the app's files and never receives your
          data.
        </Point>
        <Point icon="cloudOff" title="No account, no tracking">
          No sign-up, analytics, ads or error-reporting services.
        </Point>
        <Point icon="lock" title="Shared devices">
          Anyone using this browser profile can open APEX. Use your device lock, and "Delete all
          data" before giving the device away.
        </Point>
        <Point icon="triangleExclamationPoint" title="Browsers can remove data">
          Clearing browsing data, private windows, low storage, or (on iPhone) weeks without opening
          the site can erase it. Keep encrypted backups.
        </Point>
      </Card>
      <SectionTitle>Optional AI coach</SectionTitle>
      <Card className="space-y-4">
        <Point icon="sparkles" title="Off unless you turn it on">
          When enabled, only the categories you allow are sent, only when you ask — directly to the
          gateway, provider or local model you configure, never through the APEX website. Their
          retention policies apply to what you send.
        </Point>
        <Point icon="keyRound" title="Credentials">
          Kept in memory by default. Optional saving uses passphrase encryption; while unlocked, a
          compromised page or browser extension could still read it.
        </Point>
      </Card>
      <SectionTitle>Safety</SectionTitle>
      <Card className="space-y-4">
        <Point icon="stethoscope" title="Not medical advice">
          APEX tracks training and symptoms you report, and applies conservative rules. It does not
          diagnose or treat injuries.
        </Point>
        <Point icon="octagonExclamationPoint" title="Stop and get help">
          Sudden pain, a pop, major weakness, numbness, or loss of function: stop the exercise and
          seek medical evaluation. Chest pain, fainting or trouble breathing: call emergency
          services.
        </Point>
      </Card>
    </SettingsPage>
  )
}
