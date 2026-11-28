import { CATALOG_VERSION } from '../../domain/catalog/catalog'
import { Card, SectionTitle } from '../../ui/primitives'
import { SettingsPage } from './SettingsPage'

export function SettingsAbout() {
  return (
    <SettingsPage title="About APEX">
      <Card className="space-y-1">
        <p className="text-[15px]">
          <span className="text-text-2">Version</span>{' '}
          <span className="num font-semibold">{__APP_VERSION__}</span>
        </p>
        <p className="text-[15px]">
          <span className="text-text-2">Exercise catalog</span>{' '}
          <span className="num font-semibold">{CATALOG_VERSION}</span>
        </p>
      </Card>
      <SectionTitle>How APEX works</SectionTitle>
      <Card className="space-y-2 text-[15px] text-text-2">
        <p>
          All calculations — estimated maxes, plans, timers, safety checks — run on this device with
          deterministic, tested code. The optional AI coach can only read summaries you allow and
          suggest changes you approve.
        </p>
        <p>
          APEX is a training tool, not medical care. It does not diagnose injuries, predict injury
          risk, or replace a clinician.
        </p>
      </Card>
      <SectionTitle>Open-source notices</SectionTitle>
      <Card className="text-[15px] text-text-2">
        <p>
          Icons derived from Lucide (ISC license). React, React DOM, Zod (MIT); Dexie (Apache-2.0).
        </p>
      </Card>
    </SettingsPage>
  )
}
