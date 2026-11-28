import { useDb, useProfile } from '../../app/db-context'
import { navigate, type SettingsSection } from '../../app/router'
import type { IconName } from '../../ui/Icon'
import { List, ListRow, PageHeader, SectionTitle } from '../../ui/primitives'
import { Button } from '../../ui/Button'
import { CreatorLink } from '../../ui/Brand'

const SECTIONS: {
  section: SettingsSection
  icon: IconName
  title: string
  subtitle: string
  group: 'training' | 'app' | 'data'
}[] = [
  {
    section: 'profile',
    icon: 'user',
    title: 'Profile & lift standards',
    subtitle: 'Units, experience, schedule, standards',
    group: 'training',
  },
  {
    section: 'goals',
    icon: 'target',
    title: 'Goals',
    subtitle: 'Total, bench and other targets',
    group: 'training',
  },
  {
    section: 'equipment',
    icon: 'dumbbell',
    title: 'Equipment',
    subtitle: 'Bars, plates, dumbbells, machines',
    group: 'training',
  },
  {
    section: 'restrictions',
    icon: 'stethoscope',
    title: 'Restrictions',
    subtitle: 'Movements to avoid or limit',
    group: 'training',
  },
  {
    section: 'display',
    icon: 'sun',
    title: 'Display & timer',
    subtitle: 'Theme, motion, sound, haptics',
    group: 'app',
  },
  {
    section: 'ai',
    icon: 'sparkles',
    title: 'AI coach',
    subtitle: 'Off by default · optional provider',
    group: 'app',
  },
  {
    section: 'labs',
    icon: 'flaskConical',
    title: 'Labs',
    subtitle: 'Optional experimental features',
    group: 'app',
  },
  {
    section: 'data',
    icon: 'database',
    title: 'Data & backup',
    subtitle: 'Export, encrypted backup, restore, delete',
    group: 'data',
  },
  {
    section: 'privacy',
    icon: 'shieldCheck',
    title: 'Privacy & safety',
    subtitle: 'What stays on this device and why',
    group: 'data',
  },
  {
    section: 'about',
    icon: 'info',
    title: 'About',
    subtitle: 'Version, sources, licenses',
    group: 'data',
  },
]

/** Sections become visible as their stage ships (no non-functional entries). */
export const AVAILABLE_SECTIONS = new Set<SettingsSection>([
  'profile',
  'goals',
  'equipment',
  'restrictions',
  'display',
  'ai',
  'labs',
  'data',
  'privacy',
  'about',
])

export function Settings() {
  const profile = useProfile()
  const { mode, switchMode } = useDb()
  const groups: { key: 'training' | 'app' | 'data'; title: string }[] = [
    { key: 'training', title: 'Training' },
    { key: 'app', title: 'App' },
    { key: 'data', title: 'Data & privacy' },
  ]
  return (
    <div className="mx-auto max-w-xl px-4 pb-10">
      <PageHeader
        title="Settings"
        subtitle={profile ? undefined : 'Finish setup to unlock training settings.'}
      />
      {groups.map((g) => {
        const items = SECTIONS.filter((s) => s.group === g.key && AVAILABLE_SECTIONS.has(s.section))
        if (!items.length) return null
        return (
          <div key={g.key}>
            <SectionTitle>{g.title}</SectionTitle>
            <List>
              {items.map((s) => (
                <ListRow
                  key={s.section}
                  icon={s.icon}
                  title={s.title}
                  subtitle={s.subtitle}
                  onClick={() => navigate({ name: 'settings-section', section: s.section })}
                />
              ))}
            </List>
          </div>
        )
      })}
      <SectionTitle>Demo</SectionTitle>
      <div className="card space-y-3 p-4">
        <p className="text-[15px] text-text-2">
          {mode === 'demo'
            ? 'You are viewing a separate demo database with made-up example training.'
            : 'Explore APEX with a separate database of made-up example training. Your real data is never mixed with demo data.'}
        </p>
        <Button
          variant="secondary"
          block
          icon="layers"
          onClick={() => {
            switchMode(mode === 'demo' ? 'real' : 'demo')
            navigate({ name: 'home' })
          }}
        >
          {mode === 'demo' ? 'Exit demo — back to my data' : 'Open demo mode'}
        </Button>
      </div>
      <p className="mt-8 text-center text-[12px] text-text-3">
        APEX — by <CreatorLink />
      </p>
    </div>
  )
}
