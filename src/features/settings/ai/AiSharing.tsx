import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../../app/db-context'
import { useDashboard } from '../../../app/useDashboard'
import { useNow } from '../../../app/useNow'
import { CATEGORY_INFO, DATA_CATEGORIES, renderFragments } from '../../../ai/consent'
import { buildContext } from '../../../ai/context'
import type { AiConfig } from '../../../ai/store'
import { listSymptoms } from '../../../data/repositories/symptoms'
import { Button } from '../../../ui/Button'
import { Card, SectionTitle, Toggle } from '../../../ui/primitives'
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
          All off by default. Only allowed categories are ever sent, and only when you ask —{' '}
          {origin ? `to ${origin}` : 'to the connection you choose'}. Names, record IDs and exact
          dates are left out.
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

function PreviewSheet({ config, onClose }: { config: AiConfig; onClose: () => void }) {
  const { db, mode } = useDb()
  const profile = useProfile()
  const dashboard = useDashboard()
  const symptoms = useLiveQuery(() => listSymptoms(db), [db])
  const now = useNow(60_000)
  const fragments =
    dashboard && symptoms
      ? buildContext(
          {
            now,
            unit: profile?.unitSystem ?? 'lb',
            dashboard,
            profile: profile
              ? {
                  experience: profile.experience,
                  trainingDaysPerWeek: profile.trainingDaysPerWeek,
                  sessionMinutes: profile.sessionMinutes,
                  dotsCategory: profile.dotsCategory,
                  heightCm: profile.heightCm,
                  limitationsNote: profile.limitationsNote,
                }
              : null,
            symptoms: symptoms.map((s) => ({
              at: s.at,
              region: s.region,
              side: s.side,
              pain: s.pain,
              quality: s.quality,
              redFlagCount: Object.values(s.redFlags).filter(Boolean).length,
              note: s.note,
            })),
            demo: mode === 'demo',
          },
          config.consent,
        )
      : null
  return (
    <Sheet open onClose={onClose} title="What would be shared" size="tall">
      {!fragments ? (
        <p className="text-text-2">Preparing…</p>
      ) : fragments.length === 0 ? (
        <p className="text-text-2" data-testid="share-preview-empty">
          Nothing. With every category off, AI requests carry only your question.
        </p>
      ) : (
        <div className="space-y-3">
          <p className="text-[14px] text-text-2">
            This is the exact data block added to a request right now. Your question is added after
            it.
          </p>
          <pre
            data-testid="share-preview"
            className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-2xl bg-surface-2 p-3 text-[13px] [overflow-wrap:anywhere]"
          >
            {renderFragments(fragments)}
          </pre>
        </div>
      )}
      <div className="mt-4">
        <Button block onClick={onClose}>
          Done
        </Button>
      </div>
    </Sheet>
  )
}
