/** An AI connection for tests: a gateway with scripted replies. Nothing goes over a network. */
import { createMockAdapter, type MockOptions } from '../ai/adapters/mock'
import type { AiDeps } from '../ai/client'
import { NO_CONSENT, type Consent } from '../ai/consent'
import { ANTHROPIC_API_ORIGIN } from '../ai/origins'
import { DEFAULT_AI_CONFIG, type AiConfig, type UsageEntry } from '../ai/store'
import { CredentialVault, memoryVaultStorage } from '../ai/vault'

export const GATEWAY = 'https://ai.example.org'
const TOKEN = 'apex_client_' + 'k'.repeat(24)
export const TRAINING: Consent = { ...NO_CONSENT, training: true }

export function fakeAi(reply: MockOptions['reply'], over: Partial<AiConfig> = {}, native = true, now = Date.UTC(2026, 10, 28, 12)) {
  const mock = createMockAdapter({ reply, capabilities: { toolCalls: native } })
  const vault = new CredentialVault(memoryVaultStorage())
  const records: Omit<UsageEntry, 'id' | 'month'>[] = []
  const config: AiConfig = {
    ...DEFAULT_AI_CONFIG,
    enabled: true,
    endpoint: GATEWAY,
    consent: TRAINING,
    limits: { ...DEFAULT_AI_CONFIG.limits, perSessionUsd: 50, perMonthUsd: 100 },
    ...over,
  }
  const deps: AiDeps = {
    loadConfig: async () => config,
    vault,
    createAdapter: async () => mock,
    record: async (e) => {
      records.push(e)
    },
    monthSpend: async () => 0,
    now: () => now,
    allowlist: () => [ANTHROPIC_API_ORIGIN, GATEWAY],
    appOrigin: () => 'https://apex.example.com',
  }
  return { deps, mock, vault, records, ready: () => vault.storeInMemory(TOKEN, GATEWAY) }
}
