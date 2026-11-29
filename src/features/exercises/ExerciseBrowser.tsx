import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { useCatalog, useEquipment } from '../../app/useCatalog'
import { listPrefs } from '../../data/repositories/exercises'
import { equipmentAvailable } from '../../domain/catalog/graph'
import { CATEGORY_LABEL, PATTERN_LABEL } from '../../domain/catalog/labels'
import { PATTERN_GROUPS, searchExercises, type PatternGroup } from '../../domain/catalog/search'
import type { CatalogExercise } from '../../domain/catalog/types'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Badge, EmptyState } from '../../ui/primitives'
import { ExerciseThumbnail } from './ExerciseTechnique'

export interface ExerciseBrowserProps {
  onSelect: (e: CatalogExercise) => void
  /** Show a trailing action label (e.g. "Add") instead of a chevron. */
  actionLabel?: string
  initialQuery?: string
  autoFocus?: boolean
  excludeIds?: ReadonlySet<string>
}

export function ExerciseBrowser({
  onSelect,
  actionLabel,
  initialQuery = '',
  autoFocus,
  excludeIds,
}: ExerciseBrowserProps) {
  const { db } = useDb()
  const { exercises } = useCatalog()
  const { inventory, equipment } = useEquipment()
  const prefs = useLiveQuery(() => listPrefs(db), [db])
  const [query, setQuery] = useState(initialQuery)
  const [group, setGroup] = useState<PatternGroup | null>(null)
  const [onlyFav, setOnlyFav] = useState(false)
  const [onlyRes, setOnlyRes] = useState(false)
  const [onlyAvail, setOnlyAvail] = useState(true)
  const hasEquipment = (equipment?.length ?? 0) > 0

  const favorites = useMemo(
    () => new Set((prefs ?? []).filter((p) => p.favorite).map((p) => p.id)),
    [prefs],
  )
  const recent = useMemo(
    () => new Map((prefs ?? []).filter((p) => p.lastUsedAt).map((p) => [p.id, p.lastUsedAt!])),
    [prefs],
  )
  const results = useMemo(
    () =>
      searchExercises(exercises, query, {
        group,
        favorites,
        onlyFavorites: onlyFav,
        onlyResilience: onlyRes,
        recent,
        available: (e) => equipmentAvailable(e, inventory),
        onlyAvailable: onlyAvail && hasEquipment,
      }).filter((e) => !excludeIds?.has(e.id)),
    [
      exercises,
      query,
      group,
      favorites,
      onlyFav,
      onlyRes,
      recent,
      inventory,
      onlyAvail,
      hasEquipment,
      excludeIds,
    ],
  )

  return (
    <div>
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-text-3">
          <Icon name="search" size={20} />
        </span>
        <input
          type="search"
          inputMode="search"
          enterKeyHint="search"
          aria-label="Search exercises"
          placeholder="Search exercises, muscles, equipment"
          value={query}
          autoFocus={autoFocus}
          onChange={(e) => setQuery(e.target.value)}
          className="min-h-12 w-full rounded-2xl border border-line bg-surface pl-11 pr-4 text-[16px] placeholder:text-text-3 focus:border-info focus:outline-none focus:ring-2 focus:ring-info/30"
        />
      </div>
      <div
        className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1"
        role="group"
        aria-label="Filters"
      >
        <FilterChip on={group === null} onClick={() => setGroup(null)}>
          All
        </FilterChip>
        {(Object.keys(PATTERN_GROUPS) as PatternGroup[]).map((g) => (
          <FilterChip key={g} on={group === g} onClick={() => setGroup(group === g ? null : g)}>
            {PATTERN_GROUPS[g].label}
          </FilterChip>
        ))}
      </div>
      <div className="no-scrollbar -mx-1 mt-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <FilterChip on={onlyRes} onClick={() => setOnlyRes(!onlyRes)} icon="heartPulse">
          Tendon & stability
        </FilterChip>
        <FilterChip on={onlyFav} onClick={() => setOnlyFav(!onlyFav)} icon="star">
          Favorites
        </FilterChip>
        {hasEquipment ? (
          <FilterChip on={onlyAvail} onClick={() => setOnlyAvail(!onlyAvail)} icon="dumbbell">
            My equipment
          </FilterChip>
        ) : null}
      </div>
      <p className="mt-2 px-1 text-[13px] text-text-2" aria-live="polite">
        {results.length} exercise{results.length === 1 ? '' : 's'}
      </p>
      {results.length === 0 ? (
        <EmptyState icon="search" title="No matches">
          Try another name, clear filters, or create a custom exercise.
        </EmptyState>
      ) : (
        <ul className="card mt-2 divide-y divide-[var(--line)] overflow-hidden p-0">
          {results.slice(0, 150).map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => onSelect(e)}
                className="flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-2"
              >
                <ExerciseThumbnail id={e.id} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[15px] font-semibold leading-snug">{e.name}</span>
                    {favorites.has(e.id) ? (
                      <Icon
                        name="star"
                        size={14}
                        className="shrink-0 text-accent-ink"
                        label="Favorite"
                      />
                    ) : null}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-text-2">
                    <span>{PATTERN_LABEL[e.pattern]}</span>
                    {e.category === 'resilience' ? (
                      <Badge tone="info">{CATEGORY_LABEL.resilience}</Badge>
                    ) : e.category === 'competition' ? (
                      <Badge tone="accent">Competition</Badge>
                    ) : null}
                    {e.source === 'custom' ? <Badge>Custom</Badge> : null}
                    {hasEquipment && !equipmentAvailable(e, inventory) ? (
                      <Badge tone="warn">Needs equipment</Badge>
                    ) : null}
                  </span>
                </span>
                {actionLabel ? (
                  <span className="rounded-xl bg-surface-2 px-3 py-1.5 text-[14px] font-semibold">
                    {actionLabel}
                  </span>
                ) : (
                  <Icon name="chevronRight" size={18} className="text-text-3" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function FilterChip({
  on,
  onClick,
  children,
  icon,
}: {
  on: boolean
  onClick: () => void
  children: string
  icon?: 'star' | 'heartPulse' | 'dumbbell'
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[14px] font-semibold transition-colors',
        on ? 'border-text bg-text text-bg' : 'border-line bg-surface text-text-2 hover:text-text',
      )}
    >
      {icon ? <Icon name={icon} size={15} /> : null}
      {children}
    </button>
  )
}
