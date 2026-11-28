# ADR 0002 — Local-first storage with Dexie over IndexedDB, Zod schemas
Status: accepted (stage 00)

Decision: Dexie 4 for transactions, versioned migrations and cross-tab live queries; Zod 4 for
runtime validation at every trust boundary (writes, imports, LLM tool I/O). Repositories wrap writes
in transactions that also append audit events. Credentials live in a separate database.
Consequences: data survives reloads/offline; eviction is still possible (mitigated by persist(),
export nudges, encrypted backups). Dexie is the only non-React runtime dependency besides Zod.
