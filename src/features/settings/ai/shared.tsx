import { useCallback } from 'react'
import { saveAiConfig, type AiConfig } from '../../../ai/store'
import type { AiError } from '../../../ai/errors'
import { appOrigin, deploymentAllowlist } from '../../../ai/origins'
import { useToast } from '../../../ui/Toast'
import { Banner } from '../../../ui/primitives'

export const endpointCtx = () => ({ allowlist: deploymentAllowlist(), appOrigin: appOrigin() })

/** Saves a partial AI config; reports validation failures instead of throwing. */
export function useAiSave(): (patch: Partial<AiConfig>) => Promise<boolean> {
  const toast = useToast()
  return useCallback(
    async (patch) => {
      try {
        await saveAiConfig(patch)
        return true
      } catch {
        toast({ message: 'That setting could not be saved.', tone: 'bad' })
        return false
      }
    },
    [toast],
  )
}

export function AiErrorBanner({ error }: { error: AiError }) {
  return (
    <Banner tone={error.kind === 'aborted' ? 'neutral' : 'bad'} title={error.title} role="alert">
      {error.detail ? <span className="block">{error.detail}</span> : null}
      {error.hint ? <span className="mt-1 block">{error.hint}</span> : null}
    </Banner>
  )
}
