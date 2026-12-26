/**
 * Evidence: every fact a local tool hands to the model carries a stable ID that resolves to an
 * actual local record. Coach answers must cite these IDs; citations that do not resolve are
 * dropped and counted, never shown as evidence.
 */
import type { LocalDate } from '../domain/time/time'

export type EvidenceKind =
  | 'set'
  | 'session'
  | 'estimate'
  | 'goal'
  | 'plateau'
  | 'limiter'
  | 'week'
  | 'symptom'
  | 'area'
  | 'program'
  | 'plan'
  | 'muscle'
  | 'exercise'
  | 'equipment'
  | 'comparison'
  | 'memory'
  | 'experiment'
  | 'focus'
  | 'investigation'
  | 'fueling'

export interface EvidenceLink {
  route:
    'lift' | 'session-review' | 'plateau' | 'resilience' | 'plan' | 'exercise' | 'progress' | 'goal' | 'investigation' | 'lab' | 'body' | 'weekly-review'
  id?: string
}

export interface EvidenceRecord {
  id: string
  kind: EvidenceKind
  /** Short human summary in the athlete's units, e.g. "Bench press 225 lb × 5 · Nov 20". */
  label: string
  date?: LocalDate
  detail?: string
  link?: EvidenceLink
}

export const EVIDENCE_ID_RE = /^[a-z]+:[A-Za-z0-9:._|-]{1,140}$/

export class EvidenceRegistry {
  readonly #records = new Map<string, EvidenceRecord>()

  add(...records: EvidenceRecord[]): void {
    for (const r of records)
      if (EVIDENCE_ID_RE.test(r.id) && !this.#records.has(r.id)) this.#records.set(r.id, r)
  }

  get(id: string): EvidenceRecord | undefined {
    return this.#records.get(id)
  }

  has(id: string): boolean {
    return this.#records.has(id)
  }

  get size(): number {
    return this.#records.size
  }

  /** Records for the given IDs (unknown IDs skipped). */
  pick(ids: readonly string[]): EvidenceRecord[] {
    return [...new Set(ids)]
      .map((id) => this.#records.get(id))
      .filter((r): r is EvidenceRecord => !!r)
  }

  all(): EvidenceRecord[] {
    return [...this.#records.values()]
  }
}

/** Collects evidence while a tool writes its data, so that every reference in it has its record. */
export function citing() {
  const evidence: EvidenceRecord[] = []
  const cite = (id: string, kind: EvidenceKind, label: string, link?: EvidenceLink, date?: LocalDate): string => {
    evidence.push({ id, kind, label, ...(date ? { date } : {}), ...(link ? { link } : {}) })
    return id
  }
  return { evidence, cite }
}
