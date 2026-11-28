import { useEffect, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { appOrigin, deploymentAllowlist } from '../ai/origins'
import { readiness, type Readiness } from '../ai/readiness'
import { aiDb, loadAiConfig, monthUsage, type AiConfig } from '../ai/store'
import { vault, type VaultState } from '../ai/vault'

/** AI connection settings (device-level, no secrets). Undefined while loading. */
export function useAiConfig(): AiConfig | undefined {
  return useLiveQuery(() => loadAiConfig(aiDb()), [])
}

export function useVaultState(autoLockMinutes?: number): VaultState {
  const v = vault()
  useEffect(() => {
    void v.init()
  }, [v])
  useEffect(() => {
    if (autoLockMinutes !== undefined) v.setAutoLockMinutes(autoLockMinutes)
  }, [v, autoLockMinutes])
  return useSyncExternalStore(v.subscribe, v.getState, v.getState)
}

export function useMonthUsage(): Awaited<ReturnType<typeof monthUsage>> | undefined {
  return useLiveQuery(() => monthUsage(Date.now(), aiDb()), [])
}

export function useAiReadiness(): {
  config: AiConfig | undefined
  vault: VaultState
  status: Readiness | null
} {
  const config = useAiConfig()
  const v = useVaultState(config?.autoLockMinutes)
  const status = config
    ? readiness(config, v, { allowlist: deploymentAllowlist(), appOrigin: appOrigin() })
    : null
  return { config, vault: v, status }
}
