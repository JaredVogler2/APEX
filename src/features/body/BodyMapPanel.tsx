import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useDb, useProfile, useSetting } from '../../app/db-context'
import { useDashboard } from '../../app/useDashboard'
import { SETTINGS } from '../../data/settings'
import { getSetting, setSetting } from '../../data/repositories/settings'
import {
  BODY_REGIONS,
  muscleBalance,
  REGION_INFO,
  TONE_LABEL,
  type BalanceTone,
  type BodyRegionId,
  type RegionBalance,
} from '../../domain/body/muscleBalance'
import {
  AREA_GROUPS,
  focusIntensities,
  type AreaGroupId,
  type AreaSummary,
} from '../../domain/resilience/groups'
import { fromKg } from '../../domain/units/mass'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Sheet } from '../../ui/Sheet'
import type { Figure } from './atlas/artwork'
import { getExercise } from '../../domain/catalog/catalog'
import { MUSCLE_LABEL } from '../../domain/catalog/labels'
import {
  strengthImbalances,
  compareBenchmark,
  representativeBenchmark,
  type BenchmarkComparison,
} from '../../domain/strength/benchmarks'
import { BenchmarkDetails, benchmarkLabel, benchmarkResult } from './BenchmarkDetails'
import { BodyHeatMap, type BodyHeatMode } from './BodyHeatMap'
import { GoalTrainingPriorities } from '../progress/GoalTrainingPriorities'
import { RegionPlan } from '../progress/RegionPlan'

const SWATCH: Record<BalanceTone, string> = {
  green: 'bg-[var(--heat-green)]',
  yellow: 'bg-[var(--heat-yellow)]',
  red: 'bg-[var(--heat-red)] bg-[repeating-linear-gradient(45deg,transparent_0_2px,rgb(255_255_255/0.55)_2px_3.5px)]',
  none: 'bg-[var(--body-base)]',
}
const ORDER: Record<BalanceTone, number> = { red: 0, yellow: 1, green: 2, none: 3 }
const LIFT_NAME = { bench: 'Bench', squat: 'Squat', deadlift: 'Deadlift' } as const
const MODE_LABEL: Record<BodyHeatMode, string> = {
  heat: 'Strength heat map',
  balance: 'Muscle balance',
  focus: 'Tendon focus',
}
const LEGEND: { tone: BalanceTone; label: string; sub: string }[] = [
  { tone: 'green', label: 'Balanced', sub: 'typical range' },
  { tone: 'yellow', label: 'Moderate', sub: 'low, high or uneven' },
  { tone: 'red', label: 'Low exposure', sub: 'very low exposure' },
  { tone: 'none', label: 'No data', sub: 'not enough sets' },
]

function moveRadioFocus(event: KeyboardEvent<HTMLButtonElement>) {
  const group = event.currentTarget.parentElement
  if (!group) return
  const radios = Array.from(group.querySelectorAll<HTMLButtonElement>('button[role="radio"]'))
  const index = radios.indexOf(event.currentTarget)
  if (index < 0) return

  const last = radios.length - 1
  let next: number
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      next = index === 0 ? last : index - 1
      break
    case 'ArrowRight':
    case 'ArrowDown':
      next = index === last ? 0 : index + 1
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = last
      break
    default:
      return
  }
  event.preventDefault()
  radios[next]?.focus()
  radios[next]?.click()
}

function MaleGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      <circle cx="10" cy="14" r="5" />
      <path d="M14 10 L20 4 M15 4 H20 V9" />
    </svg>
  )
}
function FemaleGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden
    >
      <circle cx="12" cy="9" r="5" />
      <path d="M12 14 V21 M9 18 H15" />
    </svg>
  )
}

/** Weakest regions first: very low, then low or uneven (never "above range"). */
export function weakest(regions: Record<BodyRegionId, RegionBalance>, n = 3): RegionBalance[] {
  return BODY_REGIONS.map((id) => regions[id])
    .filter((r) => r.tone === 'red' || (r.tone === 'yellow' && !r.reasons[0]?.startsWith('Above')))
    .sort(
      (a, b) =>
        ORDER[a.tone] - ORDER[b.tone] ||
        (a.weeklySets ?? 0) / a.range[0] - (b.weeklySets ?? 0) / b.range[0] ||
        a.region.localeCompare(b.region),
    )
    .slice(0, n)
}

/**
 * Body heat map card (mockup-matched): Male / Female figure, modes, front and back views,
 * legend, tap-for-details, weakest areas with cropped thumbnails, strength vs target and the
 * full list. Resilience shows tendon focus; Progress shows the strength heat map.
 */
export function BodyMapPanel({
  defaultMode,
  modes = defaultMode === 'focus' ? ['focus', 'balance'] : ['heat', 'balance'],
  focusList,
  areas,
}: {
  defaultMode: BodyHeatMode
  modes?: BodyHeatMode[]
  focusList?: ReactNode
  areas?: AreaSummary[]
}) {
  const [mode, setMode] = useState<BodyHeatMode>(defaultMode)
  const [focusMetric, setFocusMetric] = useState<'load' | 'strength'>('load')
  const [selectedArea, setSelectedArea] = useState<AreaGroupId | null>(null)
  const [targets] = useSetting(SETTINGS.strengthBenchmarks)
  const { db, ctx } = useDb()
  const [selection, setSelection] = useState<{ id: BodyRegionId; source: 'sheet' | 'list' } | null>(
    null,
  )
  const selectFromMap = (id: BodyRegionId) => setSelection({ id, source: 'sheet' })
  const [figurePref, setFigurePref] = useSetting(SETTINGS.bodyFigure)
  const dash = useDashboard()
  const profile = useProfile()
  const unit = profile?.unitSystem ?? 'lb'
  const figure: Figure =
    figurePref === 'auto' ? (profile?.dotsCategory === 'female' ? 'female' : 'male') : figurePref

  const balance = useMemo(
    () =>
      dash
        ? muscleBalance({
            weeks: dash.weeks,
            asOf: dash.asOf,
            sticking: dash.sticking,
            lifts: dash.lifts.map((l) => ({
              lift: l.lift,
              latestE1rm: l.latestE1rm,
              bestE1rm84d: l.bestE1rm84d,
              targetKg: l.targetKg,
              targetBasis: l.targetBasis,
            })),
          })
        : null,
    [dash],
  )
  const evidence = useMemo(
    () => (dash?.benchmarks ?? []).map((row) => compareBenchmark(row, targets)),
    [dash, targets],
  )
  const muscleEvidence = useMemo(
    () =>
      Object.fromEntries(
        BODY_REGIONS.map((id) => [
          id,
          evidence.filter((row) =>
            getExercise(row.exerciseId)?.primary.some((muscle) =>
              REGION_INFO[id].muscles.includes(muscle),
            ),
          ),
        ]),
      ) as Record<BodyRegionId, BenchmarkComparison[]>,
    [evidence],
  )
  const tendonEvidence = useMemo(
    () =>
      Object.fromEntries(
        AREA_GROUPS.map((area) => [
          area.id,
          evidence.filter((row) =>
            getExercise(row.exerciseId)?.tissues.some(
              (tissue) => tissue.level !== 'low' && area.tissues.includes(tissue.id),
            ),
          ),
        ]),
      ) as Record<AreaGroupId, BenchmarkComparison[]>,
    [evidence],
  )
  const muscleStrength = Object.fromEntries(
    BODY_REGIONS.map((id) => {
      const row = representativeBenchmark(muscleEvidence[id])
      return [id, { tone: row ? (row.below ? 'red' : 'green') : 'none', weakSpot: false }]
    }),
  ) as Record<BodyRegionId, { tone: BalanceTone; weakSpot: boolean }>
  const imbalances = useMemo(() => strengthImbalances(evidence), [evidence])
  const laggingMuscles = new Set(imbalances.gaps.flatMap((gap) => gap.muscles))
  const volumeWithStrength = balance
    ? (Object.fromEntries(
        BODY_REGIONS.map((id) => [
          id,
          {
            ...balance.regions[id],
            weakSpot:
              balance.regions[id].weakSpot ||
              muscleStrength[id].tone === 'red' ||
              REGION_INFO[id].muscles.some((muscle) => laggingMuscles.has(muscle)),
          },
        ]),
      ) as Record<BodyRegionId, RegionBalance>)
    : undefined
  const areaTitle = AREA_GROUPS.find((area) => area.id === selectedArea)?.label
  async function saveTarget(id: string, kg: number | null) {
    await db.transaction('rw', [db.settings, db.auditEvents], async () => {
      const next = { ...(await getSetting(db, SETTINGS.strengthBenchmarks)) }
      if (kg === null) delete next[id]
      else next[id] = kg
      await setSetting(ctx(), SETTINGS.strengthBenchmarks, next)
    })
  }
  const focus = useMemo(() => (areas ? focusIntensities(areas) : undefined), [areas])
  const ok = balance?.status === 'ok'
  const sel = selection && balance ? balance.regions[selection.id] : null
  const affectedLifts = sel
    ? [
        ...new Set(
          imbalances.gaps
            .filter((gap) =>
              gap.muscles.some((muscle) => REGION_INFO[sel.region].muscles.includes(muscle)),
            )
            .map((gap) => getExercise(gap.lift.row.exerciseId)?.name ?? gap.lift.row.exerciseId),
        ),
      ]
    : []
  const weak = balance && ok ? weakest(balance.regions) : []
  const strengthRows = BODY_REGIONS.flatMap((id) => {
    const row = representativeBenchmark(muscleEvidence[id])
    return row ? [{ id, row }] : []
  }).sort((a, b) => a.row.ratio! - b.row.ratio!)
  const rows = balance
    ? [...BODY_REGIONS].sort(
        (a, b) =>
          ORDER[balance.regions[a].tone] - ORDER[balance.regions[b].tone] ||
          REGION_INFO[a].label.localeCompare(REGION_INFO[b].label),
      )
    : []
  const anyFocus = focus ? Object.values(focus).some((f) => f.intensity > 0) : false

  const title =
    mode === 'balance'
      ? ok
        ? `${balance!.weeksUsed}-week muscle balance`
        : 'Muscle balance'
      : mode === 'heat'
        ? 'Strength vs benchmark'
        : 'Tendon focus'
  const subtitle =
    mode === 'balance'
      ? ok
        ? `See how your sets were distributed over the last ${balance!.weeksUsed} full weeks.`
        : 'Log two or more weeks of training to see muscle balance.'
      : mode === 'heat'
        ? 'Recent working loads compared at the same reps, exercise, side and equipment.'
        : focusMetric === 'strength'
          ? 'Strength on exercises that meaningfully load each area. This is exercise performance rather than a tendon strength test.'
          : 'Estimated tendon and connective-tissue load over the last 7 days, compared with your most-loaded area.'

  return (
    <section aria-label="Body heat map" className="space-y-3">
      <div
        className="mx-auto flex w-full max-w-xs rounded-full bg-surface-2 p-1 shadow-[inset_0_0_0_1px_var(--card-border)]"
        role="radiogroup"
        aria-label="Figure"
      >
        {(['male', 'female'] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={figure === f}
            tabIndex={figure === f ? 0 : -1}
            onKeyDown={moveRadioFocus}
            onClick={() => void setFigurePref(f)}
            className={cx(
              'flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-semibold transition-colors',
              figure === f ? 'bg-text text-bg shadow-sm' : 'text-text-2 hover:text-text',
            )}
          >
            {f === 'male' ? <MaleGlyph /> : <FemaleGlyph />}
            {f === 'male' ? 'Male' : 'Female'}
          </button>
        ))}
      </div>
      <div
        className="flex w-full gap-1 rounded-2xl bg-surface-2 p-1"
        role="radiogroup"
        aria-label="Heat map"
      >
        {modes.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            tabIndex={mode === m ? 0 : -1}
            onKeyDown={moveRadioFocus}
            onClick={() => {
              setMode(m)
              setSelection(null)
            }}
            className={cx(
              'min-h-11 min-w-0 flex-1 rounded-xl px-2 text-[15px] font-semibold leading-tight',
              mode === m ? 'bg-surface text-text shadow-sm' : 'text-text-2 hover:text-text',
            )}
          >
            {MODE_LABEL[m]}
          </button>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,460px)_1fr] lg:items-start">
        <div className="rounded-3xl border border-[var(--card-border)] bg-surface p-3.5 shadow-[var(--shadow)] lg:sticky lg:top-4">
          <h2 className="text-[22px] font-bold leading-tight">{title}</h2>
          <p className="mt-0.5 text-[13px] text-text-2">{subtitle}</p>
          {mode === 'focus' ? (
            <div className="mt-2 flex flex-wrap gap-2" aria-label="Tendon map measure">
              {(['load', 'strength'] as const).map((metric) => (
                <button
                  key={metric}
                  type="button"
                  aria-pressed={focusMetric === metric}
                  onClick={() => setFocusMetric(metric)}
                  className={cx(
                    'min-h-11 rounded-xl px-3 text-[13px] font-semibold',
                    focusMetric === metric ? 'bg-text text-bg' : 'bg-surface-2 text-text-2',
                  )}
                >
                  {metric === 'load' ? 'Training load' : 'Exercise strength'}
                </button>
              ))}
            </div>
          ) : null}

          <div className="mt-3 rounded-2xl bg-[radial-gradient(ellipse_at_top,var(--surface)_35%,var(--body-panel)_100%)] px-1 pb-2 pt-1">
            <BodyHeatMap
              figure={figure}
              mode={mode === 'heat' ? 'balance' : mode}
              balance={mode === 'heat' ? muscleStrength : volumeWithStrength}
              focus={focus}
              tendonStrength={
                mode === 'focus' && focusMetric === 'strength'
                  ? Object.fromEntries(
                      AREA_GROUPS.map((area) => [
                        area.id,
                        representativeBenchmark(tendonEvidence[area.id])?.below,
                      ]),
                    )
                  : undefined
              }
              selected={selection?.id}
              onSelect={balance && mode !== 'focus' ? selectFromMap : undefined}
            />
            <div className="-mt-1 grid grid-cols-2 text-center" aria-hidden>
              <span className="mx-auto rounded-full bg-surface-2 px-3 py-0.5 text-[12px] font-semibold text-text-2">
                Front
              </span>
              <span className="mx-auto rounded-full bg-surface-2 px-3 py-0.5 text-[12px] font-semibold text-text-2">
                Back
              </span>
            </div>
          </div>
          {mode === 'balance' ? (
            <ul
              className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 min-[390px]:grid-cols-4"
              data-testid="balance-legend"
            >
              {LEGEND.map((l) => (
                <li key={l.tone} className="flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-0.5">
                  <span
                    className={cx(
                      'mt-0.5 inline-block size-4 shrink-0 rounded-[5px] ring-1 ring-[var(--body-outline)]/50',
                      SWATCH[l.tone],
                    )}
                    aria-hidden
                  />
                  <span className="leading-tight">
                    <span className="block text-[13px] font-semibold">{l.label}</span>
                    <span className="block text-[11px] text-text-3">{l.sub}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : mode === 'heat' || focusMetric === 'strength' ? (
            <p className="mt-3 text-[13px] text-text-2" data-testid="heat-legend">
              Red · below benchmark &nbsp; Green · benchmark met &nbsp; Gray · no comparison
            </p>
          ) : (
            <div className="mt-3 space-y-1.5" data-testid="focus-legend">
              <div className="flex items-center gap-2 text-[12px] text-text-2">
                <span>Less</span>
                <span
                  className="h-2.5 flex-1 rounded-full bg-gradient-to-r from-[#d3e7fa] to-[#174fc5] shadow-[inset_0_0_0_1px_var(--body-outline)]"
                  aria-hidden
                />
                <span>More</span>
              </div>
              <p className="text-[12px] text-text-3">
                <span
                  className="mr-1 inline-block size-3 rounded-full border-[1.5px] border-dashed border-[var(--heat-flag)] align-middle"
                  aria-hidden
                />{' '}
                symptom flag
              </p>
              {!anyFocus ? (
                <p className="text-[13px] text-text-2">No logged sets in the last 7 days yet.</p>
              ) : null}
            </div>
          )}
          {mode === 'balance' ? (
            <p className="mt-2 text-[12px] text-text-3">
              Dashed outline · strength gap, imbalance or sticking-point note
            </p>
          ) : null}
          {mode !== 'focus' && (ok || mode === 'heat') ? (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[13px] italic text-text-2">
              <Icon name="hand" size={15} /> Tap a region for details
            </p>
          ) : null}
        </div>

        <div className="min-w-0 space-y-3">
          {mode !== 'focus' ? (
            <section className="card space-y-2 p-3" aria-label="Related strength gaps">
              <h3 className="text-[17px] font-bold">Related strength gaps</h3>
              {imbalances.compared === 0 ? (
                <p className="text-[13px] text-text-2">
                  Log comparable sets for related exercises or set personal targets to check for
                  strength gaps.
                </p>
              ) : imbalances.gaps.length === 0 ? (
                <p className="text-[13px] text-text-2">
                  No clear gap across the related exercises you can currently compare.
                </p>
              ) : (
                <>
                  <p className="text-[13px] text-text-2">
                    An exercise can lag if it improves more slowly or falls short of its target
                    while a related lift is at least 10 percentage points ahead. Investigate these
                    leads alongside technique, fatigue and symptoms.
                  </p>
                  {imbalances.gaps.map((gap, index) => (
                    <details
                      key={`${gap.lift.row.id}:${gap.support.row.id}`}
                      open={index === 0}
                      className="rounded-xl border border-line p-2.5"
                    >
                      <summary className="min-h-11 cursor-pointer break-words text-[14px] font-semibold">
                        {getExercise(gap.support.row.exerciseId)?.name} may be lagging for{' '}
                        {getExercise(gap.lift.row.exerciseId)?.name}
                      </summary>
                      <p className="text-[13px] text-text-2">
                        Muscle groups to investigate:{' '}
                        {gap.muscles.map((muscle) => MUSCLE_LABEL[muscle]).join(', ')}
                      </p>
                      {[gap.lift, gap.support].map(({ row, benchmarkKg, ratio }) => (
                        <p key={row.id} className="break-words text-[13px] text-text-2">
                          {benchmarkLabel(row)} · {Number(fromKg(row.recentKg, unit).toFixed(1))} /{' '}
                          {Number(fromKg(benchmarkKg, unit).toFixed(1))} {unit} (
                          {Math.round(ratio * 100)}%)
                        </p>
                      ))}
                      <p className="mt-1 text-[12px] text-text-3">
                        {gap.basis === 'targets'
                          ? 'Compared with your targets.'
                          : 'Compared with earlier bests.'}{' '}
                        {gap.relationship}
                      </p>
                      <p className="mt-1 text-[13px] text-text-2">
                        Consider prioritizing the lagging exercise and tracking whether the other
                        lift improves.
                      </p>
                    </details>
                  ))}
                </>
              )}
            </section>
          ) : null}
          {mode === 'balance' && weak.length ? (
            <div className="card p-0" data-testid="weakest-areas">
              <h3 className="px-4 pb-1 pt-3 text-[18px] font-bold">Areas with low exposure</h3>
              <ul className="divide-y divide-[var(--line)]">
                {weak.map((r) => (
                  <li key={r.region}>
                    <button
                      type="button"
                      onClick={() => selectFromMap(r.region)}
                      className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2"
                    >
                      <span className="size-14 shrink-0 overflow-hidden rounded-xl bg-[var(--body-panel)] ring-1 ring-[var(--card-border)]">
                        <BodyHeatMap
                          figure={figure}
                          mode="balance"
                          thumbnail={{ region: r.region, tone: r.tone }}
                          className="isolate block size-full"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[16px] font-semibold">
                          {REGION_INFO[r.region].label}
                        </span>
                        <span className="block truncate text-[12px] text-text-2">
                          {r.weeklySets !== null
                            ? `${r.weeklySets} sets/week · typical ${r.range[0]}–${r.range[1]}`
                            : ''}
                        </span>
                      </span>
                      <span
                        className={cx(
                          'shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold',
                          r.tone === 'red' ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn',
                        )}
                      >
                        {r.tone === 'red'
                          ? 'Very low'
                          : r.reasons.some((x) => /%/.test(x))
                            ? 'Uneven'
                            : 'Low'}
                      </span>
                      <Icon name="chevronRight" size={16} className="shrink-0 text-text-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {mode === 'heat' ? (
            <div className="card space-y-1 p-3" data-testid="strength-evidence">
              <h3 className="text-[17px] font-bold">Exercise benchmarks</h3>
              {strengthRows.length === 0 ? (
                <p className="text-[13px] text-text-2">
                  Tap a muscle or pick an area below to view its logged lifts and set a target.
                </p>
              ) : null}
              {strengthRows.map(({ id, row }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectFromMap(id)}
                  className="block min-h-11 w-full rounded-xl px-2 py-2 text-left hover:bg-surface-2"
                >
                  <span className="block font-semibold">{REGION_INFO[id].label}</span>
                  <span className="block text-[13px] text-text-2">{benchmarkLabel(row)}</span>
                  <span className="block text-[13px] text-text-2">
                    {benchmarkResult(row, unit)}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
          {mode === 'focus' && focusMetric === 'strength' ? (
            <div className="card space-y-1 p-3">
              <h3 className="text-[17px] font-bold">Strength evidence by area</h3>
              {AREA_GROUPS.map((area) => {
                const row = representativeBenchmark(tendonEvidence[area.id])
                return (
                  <button
                    key={area.id}
                    type="button"
                    onClick={() => setSelectedArea(area.id)}
                    className="block min-h-11 w-full rounded-xl px-2 py-2 text-left hover:bg-surface-2"
                  >
                    <span className="block font-semibold">{area.label}</span>
                    <span className="block text-[13px] text-text-2">
                      {row
                        ? `${getExercise(row.exerciseId)?.name ?? row.exerciseId} · ${benchmarkResult(row, unit)}`
                        : 'No strength comparison yet'}
                      {focus?.[area.id]?.flagged ? ' · Symptom flag' : ''}
                    </span>
                  </button>
                )
              })}
            </div>
          ) : null}
          {mode !== 'focus' && balance && balance.lifts.some((l) => l.ratio !== null) ? (
            <div className="rounded-2xl border border-[var(--card-border)] bg-surface p-3">
              <p className="text-[13px] font-semibold text-text-2">
                Strength vs target (recent estimated max)
              </p>
              <ul className="mt-2 grid grid-cols-3 gap-2">
                {balance.lifts.map((l) => (
                  <li
                    key={l.lift}
                    className="min-w-0 rounded-xl bg-surface-2/70 px-2 py-2 text-center"
                  >
                    <span className="flex items-center justify-center gap-1.5 text-[13px] font-semibold">
                      <span
                        className={cx('inline-block size-2.5 rounded-full', SWATCH[l.tone])}
                        aria-hidden
                      />
                      {LIFT_NAME[l.lift]}
                    </span>
                    <span className="num block text-[18px] font-bold">
                      {l.ratio !== null ? `${Math.round(l.ratio * 100)}%` : '—'}
                    </span>
                    <span className="num block truncate text-[11px] text-text-3">
                      {l.currentKg !== null && l.targetKg !== null
                        ? `${Math.round(fromKg(l.currentKg, unit))} / ${Math.round(fromKg(l.targetKg, unit))} ${unit}`
                        : 'No target'}
                    </span>
                    <span className="sr-only">
                      {l.ratio === null
                        ? 'No target'
                        : l.ratio >= 1
                          ? 'Target met'
                          : 'Below target'}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {mode !== 'focus' && balance ? (
            <details className="group card p-0" open={mode === 'balance' && !weak.length}>
              <summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 text-[15px] font-semibold">
                All muscles
                <Icon
                  name="chevronDown"
                  size={16}
                  className="text-text-3 transition-transform group-open:rotate-180"
                />
              </summary>
              <ul
                className="divide-y divide-[var(--line)] border-t border-[var(--line)]"
                aria-label="Muscle balance by region"
              >
                {rows.map((id) => {
                  const r = balance.regions[id]
                  const strengthMode = mode === 'heat'
                  const tone = strengthMode ? muscleStrength[id].tone : r.tone
                  const status = strengthMode
                    ? tone === 'red'
                      ? 'Below benchmark'
                      : tone === 'green'
                        ? 'Benchmark met'
                        : 'No comparison'
                    : TONE_LABEL[tone]
                  const open = selection?.id === id && selection.source === 'list'
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        aria-expanded={mode === 'heat' ? undefined : open}
                        aria-haspopup={mode === 'heat' ? 'dialog' : undefined}
                        onClick={() =>
                          mode === 'heat'
                            ? selectFromMap(id)
                            : setSelection(open ? null : { id, source: 'list' })
                        }
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2"
                      >
                        <span
                          className={cx(
                            'inline-block size-3.5 shrink-0 rounded-sm ring-1 ring-[var(--body-outline)]/60',
                            SWATCH[tone],
                          )}
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-semibold">
                            {REGION_INFO[id].label}
                            {r.weakSpot ? (
                              <span className="ml-1 text-[12px] font-semibold text-text-2">
                                · sticking-point note
                              </span>
                            ) : null}
                          </span>
                          <span className="num block text-[12px] text-text-2">
                            {r.weeklySets !== null
                              ? `${r.weeklySets} sets/week · typical ${r.range[0]}–${r.range[1]}`
                              : 'No data yet'}
                          </span>
                        </span>
                        <span
                          className={cx(
                            'shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold',
                            tone === 'red'
                              ? 'bg-bad-soft text-bad'
                              : tone === 'yellow'
                                ? 'bg-warn-soft text-warn'
                                : tone === 'green'
                                  ? 'bg-good-soft text-good'
                                  : 'bg-surface-2 text-text-2',
                          )}
                        >
                          {status}
                        </span>
                      </button>
                      {open ? (
                        <div className="px-4 pb-2 pl-7 text-[13px]">
                          <ul className="list-disc space-y-0.5 pl-4 text-text-2">
                            {r.reasons.map((x) => <li key={x}>{x}</li>)}
                          </ul>
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            onClick={() => selectFromMap(id)}
                            className="min-h-11 px-2 font-semibold text-accent-ink"
                          >
                            View muscle details
                          </button>
                        </div>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </details>
          ) : null}
          {mode === 'focus' && focusMetric === 'load' ? focusList : null}
        </div>
      </div>
      <Sheet
        open={!!sel && selection?.source === 'sheet'}
        onClose={() => setSelection(null)}
        title={sel ? REGION_INFO[sel.region].label : undefined}
      >
        {sel && mode === 'balance' ? (
          <>
            <p className="flex items-center gap-2 text-[15px] font-semibold">
              <span className={cx('size-3 rounded-sm', SWATCH[sel.tone])} aria-hidden />
              {TONE_LABEL[sel.tone]}
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] text-text-2">
              {sel.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            <RegionPlan region={sel.region} />
          </>
        ) : null}
        {affectedLifts.length ? (
          <p className="mt-3 text-[14px] text-text-2">
            Related lifts to review: {affectedLifts.join(', ')}.
          </p>
        ) : null}
        {sel && dash ? <GoalTrainingPriorities dash={dash} unit={unit} region={sel.region} /> : null}
        {sel ? (
          <BenchmarkDetails
            key={sel.region}
            rows={muscleEvidence[sel.region]}
            preferred={representativeBenchmark(muscleEvidence[sel.region])}
            unit={unit}
            onSave={saveTarget}
          />
        ) : null}
      </Sheet>
      <Sheet open={selectedArea !== null} onClose={() => setSelectedArea(null)} title={areaTitle}>
        {selectedArea ? (
          <BenchmarkDetails
            key={selectedArea}
            rows={tendonEvidence[selectedArea]}
            preferred={representativeBenchmark(tendonEvidence[selectedArea])}
            unit={unit}
            onSave={saveTarget}
          />
        ) : null}
      </Sheet>
    </section>
  )
}
