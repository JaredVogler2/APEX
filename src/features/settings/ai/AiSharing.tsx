import { useEffect, useState } from 'react'
import { useDb } from '../../../app/db-context'
import { CATEGORY_INFO, DATA_CATEGORIES } from '../../../ai/consent'
import type { AiConfig } from '../../../ai/store'
import type { CoachEnv } from '../../../coach/env'
import type * as CoachPreview from '../../../coach/preview'
import { systemClock } from '../../../domain/time/time'
import { Button } from '../../../ui/Button'
import { Icon } from '../../../ui/Icon'
import { Card, SectionTitle, Skeleton, Toggle } from '../../../ui/primitives'
import { Sheet } from '../../../ui/Sheet'
import { useAiSave } from './shared'

export function AiSharing({ config, origin }: { config: AiConfig; origin: string | null }) {
  const save = useAiSave()
  const [preview, setPreview] = useState(false)
  return (
    <>
      <SectionTitle>What can be shared</SectionTitle>
      <Card className="space-y-1">
        <p className="pb-1 text-[14px] text-text-2">
          All off by default. Only what you switch on is ever sent, and only when you ask —{' '}
          {origin ? `to ${origin}` : 'to the connection you choose'}.
        </p>
        {DATA_CATEGORIES.map((c) => (
          <Toggle
            key={c}
            checked={CATEGORY_INFO[c].available && config.consent[c]}
            disabled={!CATEGORY_INFO[c].available}
            onChange={(v) => void save({ consent: { ...config.consent, [c]: v } })}
            label={CATEGORY_INFO[c].title}
            description={CATEGORY_INFO[c].description}
          />
        ))}
        <div className="pt-2">
          <Button size="sm" icon="eye" onClick={() => setPreview(true)}>
            Preview what would be shared
          </Button>
        </div>
        <p className="pt-2 text-[13px] text-text-2">
          What you send is handled under your provider’s (or gateway’s) retention policy. The APEX
          website never receives it.
        </p>
      </Card>
      {preview ? <PreviewSheet config={config} onClose={() => setPreview(false)} /> : null}
    </>
  )
}

/** The real thing: the coach's own tools, run with what is switched on right now. */
function PreviewSheet({ config: { consent }, onClose }: { config: AiConfig; onClose: () => void }) {
  const shared = DATA_CATEGORIES.filter((c) => CATEGORY_INFO[c].available && consent[c])
  return (
    <Sheet open onClose={onClose} title="What would be shared" size="tall">
      {shared.length ? (
        <Preview consent={consent} />
      ) : (
        <p className="text-text-2" data-testid="share-preview-empty">
          Nothing. With every category off, AI requests carry only your question.
        </p>
      )}
      <div className="mt-4">
        <Button block onClick={onClose}>
          Done
        </Button>
      </div>
    </Sheet>
  )
}

function Preview({ consent }: Pick<AiConfig, 'consent'>) {
  const { db, mode } = useDb()
  const [state, setState] = useState<{ env: CoachEnv; from: typeof CoachPreview } | 'failed' | null>(null)
  useEffect(() => {
    let open = true
    // Loaded here, so that the settings don't carry the whole coach with them.
    void Promise.all([import('../../../coach/preview'), import('../../../coach/buildEnv')])
      .then(async ([from, { buildCoachEnv }]) => ({ from, env: await buildCoachEnv(db, { now: Date.now(), tz: systemClock.timeZone(), consent, demo: mode === 'demo' }) }))
      .then((s) => open && setState(s), () => open && setState('failed'))
    return () => {
      open = false
    }
  }, [db, mode, consent])

  if (state === 'failed') return <p className="text-[15px]">The preview couldn’t be made. Close it and try again.</p>
  if (!state) return <div aria-busy><Skeleton className="h-40" /></div>
  const { env, from } = state
  const first = from.opening(env)
  const parts = from.sharedParts(consent)
  return (
    <div className="space-y-4 text-[15px]">
      {first ? (
        <div>
          <p className="mb-2">This goes along with every question:</p>
          <Sent text={first} label="Sent with every question" testId="share-preview" />
        </div>
      ) : null}
      {parts.length ? (
        <div>
          <p>Your AI can then ask for any of these. Open one to read it as it would go out right now.</p>
          {DATA_CATEGORIES.filter((c) => parts.some((p) => p.category === c)).map((c) => (
            <section key={c} aria-label={CATEGORY_INFO[c].title} className="mt-3">
              <h3 className="mb-1 text-[13px] font-semibold text-text-2">{CATEGORY_INFO[c].title}</h3>
              <div className="divide-y divide-[var(--line)] border-y border-line">
                {parts.filter((p) => p.category === c).map((p) => <Part key={p.name} part={p} read={() => from.readPart(env, p.name)} />)}
              </div>
            </section>
          ))}
        </div>
      ) : null}
      <p className="text-[14px] text-text-2">
        Your question goes along too, and so do the last answers of the same conversation. When your AI suggests a change, it reads back what that change does to your plan.
      </p>
    </div>
  )
}

function Part({ part, read }: { part: CoachPreview.SharePart; read: () => Promise<string> }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <details
      className="group"
      data-testid="share-part"
      onToggle={(e) => {
        if (e.currentTarget.open && text === null) void read().then(setText)
      }}
    >
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3">
        {part.title}
        <Icon name="chevronDown" size={16} className="shrink-0 text-text-3 transition-transform group-open:rotate-180" />
      </summary>
      <div className="pb-3">{text === null ? <Skeleton className="h-24" /> : <Sent text={text} label={part.title} />}</div>
    </details>
  )
}

function Sent({ text, label, testId }: { text: string; label: string; testId?: string }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className="max-h-[45vh] overflow-auto rounded-2xl bg-surface-2 p-3" data-testid={testId}>
      <pre className="whitespace-pre-wrap text-[13px] [overflow-wrap:anywhere]">{text}</pre>
    </div>
  )
}
