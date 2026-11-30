/**
 * Device-level AI storage, separate from the training database: connection settings (no secrets),
 * the encrypted credential envelope, and a usage ledger (token counts and estimated cost only —
 * never prompts or replies). This database is excluded from exports and backups and is shared by
 * the real and demo training databases.
 */
import Dexie, { type Table } from 'dexie'
import { z } from 'zod'
import { EnvelopeSchema, type Envelope } from '../data/crypto'
import { AI_DB_NAME } from '../data/storage'
import { MODEL_ID_RE } from './origins'
import { monthKey } from './budget'
import { DEFAULT_ANTHROPIC_MODEL, RECOMMENDED_TIER_MODELS } from './routing'

export { AI_DB_NAME }

export const AnthropicWorkspaceIdSchema = z
  .string()
  .max(128)
  .regex(/^wrkspc_[A-Za-z0-9]+$/)

export const AiConfigSchema = z.object({
  enabled: z.boolean(),
  provider: z.enum(['anthropic', 'openai-compatible']),
  mode: z.enum(['gateway', 'direct', 'loopback']),
  /** Base URL for gateway/loopback connections. Never contains credentials or query strings. */
  endpoint: z.string().max(300),
  model: z.string().regex(MODEL_ID_RE),
  depth: z.enum(['fast', 'balanced', 'deep']),
  /**
   * Optional model per request tier (Anthropic connections; null = the main model). Chosen by the
   * athlete in advanced settings; routing never picks or escalates a model on its own.
   */
  tierModels: z
    .object({
      live: z.string().regex(MODEL_ID_RE).nullable(),
      analyst: z.string().regex(MODEL_ID_RE).nullable(),
      strategist: z.string().regex(MODEL_ID_RE).nullable(),
    })
    .default({ live: null, analyst: null, strategist: null }),
  /** Anthropic server-side retry on a fallback model when the requested model declines. */
  fallbacks: z.boolean(),
  consent: z.object({
    training: z.boolean(),
    recovery: z.boolean(),
    profile: z.boolean(),
    nutrition: z.boolean().default(false),
    notes: z.boolean(),
    media: z.boolean(),
  }),
  limits: z.object({
    perCallUsd: z.number().min(0.01).max(100),
    perSessionUsd: z.number().min(0.01).max(1000),
    perMonthUsd: z.number().min(0.01).max(10_000),
    maxOutputTokens: z.number().int().min(256).max(64_000),
  }),
  /** USD per million tokens, for models without a known list price. */
  customPrice: z
    .object({ input: z.number().min(0).max(1000), output: z.number().min(0).max(1000) })
    .nullable(),
  /** When the athlete acknowledged the browser-direct risks (required for direct mode). */
  directAcknowledgedAt: z.number().int().nullable(),
  /** Direct Anthropic workspace selection for keys created without a workspace. */
  anthropicWorkspaceId: AnthropicWorkspaceIdSchema.nullable().default(null),
  /** Idle minutes before the credential is locked (or forgotten if memory-only). 0 = until closed. */
  autoLockMinutes: z.number().int().min(0).max(1440),
  /** Destination and data categories the athlete confirmed for coach requests (shown again on change). */
  coachAck: z
    .object({
      origin: z.string().max(300),
      categories: z.array(z.string().max(20)).max(10),
      at: z.number().int(),
    })
    .nullable()
    .optional(),
  lastTest: z
    .object({
      at: z.number().int(),
      ok: z.boolean(),
      message: z.string().max(400),
      origin: z.string().max(300),
      model: z.string().max(130),
    })
    .nullable(),
})
export type AiConfig = z.infer<typeof AiConfigSchema>

export const DEFAULT_AI_CONFIG: AiConfig = {
  enabled: false,
  provider: 'anthropic',
  mode: 'gateway',
  endpoint: '',
  model: DEFAULT_ANTHROPIC_MODEL,
  depth: 'balanced',
  tierModels: { live: RECOMMENDED_TIER_MODELS.live, analyst: null, strategist: null },
  fallbacks: false,
  consent: { training: false, recovery: false, profile: false, nutrition: false, notes: false, media: false },
  limits: { perCallUsd: 0.5, perSessionUsd: 2, perMonthUsd: 10, maxOutputTokens: 8000 },
  customPrice: null,
  directAcknowledgedAt: null,
  anthropicWorkspaceId: null,
  autoLockMinutes: 30,
  lastTest: null,
}

export const VaultRecordSchema = z.object({
  envelope: EnvelopeSchema,
  hint: z.string().max(12),
  createdAt: z.number().int(),
})
export type VaultRecord = z.infer<typeof VaultRecordSchema> & { envelope: Envelope }

export const UsageEntrySchema = z.object({
  id: z.string(),
  at: z.number().int(),
  month: z.string(),
  purpose: z.string().max(60),
  provider: z.string().max(40),
  model: z.string().max(130),
  inputTokens: z.number().int().min(0),
  outputTokens: z.number().int().min(0),
  cacheReadTokens: z.number().int().min(0),
  cacheWriteTokens: z.number().int().min(0),
  costUsd: z.number().min(0).nullable(),
  /** True when tokens were estimated locally (aborted or failed mid-stream). */
  estimated: z.boolean(),
  status: z.enum(['ok', 'error', 'aborted']),
  errorKind: z.string().max(40).nullable(),
})
export type UsageEntry = z.infer<typeof UsageEntrySchema>

export class AiDB extends Dexie {
  config!: Table<{ key: string; value: unknown; updatedAt: number }, string>
  vault!: Table<{ key: string; value: unknown }, string>
  usage!: Table<UsageEntry, string>
  constructor(name = AI_DB_NAME) {
    super(name)
    this.version(1).stores({ config: 'key', vault: 'key', usage: 'id, at, month' })
  }
}

let singleton: AiDB | null = null
export function aiDb(): AiDB {
  if (!singleton) singleton = new AiDB()
  return singleton
}

export async function loadAiConfig(db: AiDB = aiDb()): Promise<AiConfig> {
  const row = await db.config.get('ai')
  const parsed = AiConfigSchema.safeParse(row?.value)
  return parsed.success ? parsed.data : DEFAULT_AI_CONFIG
}

export async function saveAiConfig(
  patch: Partial<AiConfig>,
  db: AiDB = aiDb(),
  now = Date.now(),
): Promise<AiConfig> {
  return db.transaction('rw', db.config, async () => {
    const next = AiConfigSchema.parse({ ...(await loadAiConfig(db)), ...patch })
    await db.config.put({ key: 'ai', value: next, updatedAt: now })
    return next
  })
}

export async function recordUsage(
  entry: Omit<UsageEntry, 'id' | 'month'>,
  db: AiDB = aiDb(),
): Promise<UsageEntry> {
  const full = UsageEntrySchema.parse({
    ...entry,
    id: `${entry.at.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    month: monthKey(entry.at),
  })
  await db.usage.put(full)
  return full
}

export async function monthUsage(
  at: number,
  db: AiDB = aiDb(),
): Promise<{
  usd: number
  calls: number
  unknownCost: number
  inputTokens: number
  outputTokens: number
}> {
  const rows = await db.usage.where('month').equals(monthKey(at)).toArray()
  return {
    usd: rows.reduce((s, r) => s + (r.costUsd ?? 0), 0),
    calls: rows.length,
    unknownCost: rows.filter((r) => r.costUsd === null).length,
    inputTokens: rows.reduce(
      (s, r) => s + r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens,
      0,
    ),
    outputTokens: rows.reduce((s, r) => s + r.outputTokens, 0),
  }
}

export async function clearUsage(db: AiDB = aiDb()): Promise<void> {
  await db.usage.clear()
}

/** Closes the AI database connection if one is open (before deleting all data). */
export function closeAiDb(): void {
  singleton?.close()
  singleton = null
}

/** Removes every AI setting, the saved credential and the usage log from this device. */
export async function deleteAiDatabase(): Promise<void> {
  closeAiDb()
  await Dexie.delete(AI_DB_NAME)
}
