import type { ReactNode } from 'react'
import { back } from '../../app/router'
import { Icon } from '../../ui/Icon'
import { PageHeader } from '../../ui/primitives'

export function BackButton({ label = 'Back', onClick }: { label?: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick ?? (() => back({ name: 'settings' }))}
      className="-ml-2 mb-1 flex min-h-11 items-center gap-1 rounded-xl px-2 font-semibold text-accent-ink hover:bg-surface-2"
    >
      <Icon name="chevronLeft" size={20} />
      {label}
    </button>
  )
}

export function SettingsPage({
  title,
  subtitle,
  children,
  actions,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="mx-auto max-w-xl px-4 pb-10">
      <PageHeader
        title={title}
        subtitle={subtitle}
        back={<BackButton label="Settings" />}
        actions={actions}
      />
      {children}
    </div>
  )
}
