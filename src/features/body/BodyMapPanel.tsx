import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useProfile, useSetting } from '../../app/db-context'
import { useDashboard } from '../../app/useDashboard'
import { SETTINGS } from '../../data/settings'
import { BODY_REGIONS, muscleBalance, REGION_INFO, TONE_LABEL, type BalanceTone, type BodyRegionId, type RegionBalance } from '../../domain/body/muscleBalance'
import { focusIntensities, type AreaSummary } from '../../domain/resilience/groups'
import { fromKg } from '../../domain/units/mass'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Sheet } from '../../ui/Sheet'
import type { Figure } from './anatomy'
import { BodyHeatMap, type BodyHeatMode } from './BodyHeatMap'

const SWATCH: Record<BalanceTone, string> = {
  green: 'bg-[var(--heat-green)]',
  yellow: 'bg-[var(--heat-yellow)]',
  red: 'bg-[var(--heat-red)] bg-[repeating-linear-gradient(45deg,transparent_0_2px,rgb(255_255_255/0.55)_2px_3.5px)]',
  none: 'bg-[var(--body-base)]',
}
const ORDER: Record<BalanceTone, number> = { red: 0, yellow: 1, green: 2, none: 3 }
const LIFT_NAME = { bench: 'Bench', squat: 'Squat', deadlift: 'Deadlift' } as const
const MODE_LABEL: Record<BodyHeatMode, string> = { heat: 'Strength heat map', balance: 'Muscle balance', focus: 'Tendon focus' }
const LEGEND: { tone: BalanceTone; label: string; sub: string }[] = [
  { tone: 'green', label: 'Balanced', sub: 'typical range' },
  { tone: 'yellow', label: 'Moderate', sub: 'low, high or uneven' },
  { tone: 'red', label: 'Weak spot', sub: 'very low stimulus' },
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
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <circle cx="10" cy="14" r="5" />
      <path d="M14 10 L20 4 M15 4 H20 V9" />
    </svg>
  )
}
function FemaleGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <circle cx="12" cy="9" r="5" />
      <path d="M12 14 V21 M9 18 H15" />
    </svg>
  )
}

/** Weakest regions first: very low, then low or uneven (never "above range"). */
export function weakest(regions: Record<BodyRegionId, RegionBalance>, n = 3): RegionBalance[] {
  return BODY_REGIONS.map((id) => regions[id])
    .filter((r) => r.tone === 'red' || (r.tone === 'yellow' && !r.reasons[0]?.startsWith('Above')))
    .sort((a, b) => ORDER[a.tone] - ORDER[b.tone] || (a.weeklySets ?? 0) / a.range[0] - (b.weeklySets ?? 0) / b.range[0] || a.region.localeCompare(b.region))
    .slice(0, n)
}

/**
 * Body heat map card (mockup-matched): Male / Female figure, modes, front and back views,
 * legend, tap-for-details, weakest areas with cropped thumbnails, strength vs target and the
 * full list. Resilience shows tendon focus; Progress shows the strength heat map.
 */
export function BodyMapPanel({ defaultMode, modes = defaultMode === 'focus' ? ['focus', 'balance'] : ['heat', 'balance'], focusList, areas }: { defaultMode: BodyHeatMode; modes?: BodyHeatMode[]; focusList?: ReactNode; areas?: AreaSummary[] }) {
  const [mode, setMode] = useState<BodyHeatMode>(defaultMode)
  const [selection, setSelection] = useState<{ id: BodyRegionId; source: 'sheet' | 'list' } | null>(null)
  const selectFromMap = (id: BodyRegionId) => setSelection({ id, source: 'sheet' })
  const [figurePref, setFigurePref] = useSetting(SETTINGS.bodyFigure)
  const dash = useDashboard()
  const profile = useProfile()
  const unit = profile?.unitSystem ?? 'lb'
  const figure: Figure = figurePref === 'auto' ? (profile?.dotsCategory === 'female' ? 'female' : 'male') : figurePref

  const balance = useMemo(
    () =>
      dash
        ? muscleBalance({
            weeks: dash.weeks,
            asOf: dash.asOf,
            sticking: dash.sticking,
            lifts: dash.lifts.map((l) => ({ lift: l.lift, latestE1rm: l.latestE1rm, bestE1rm84d: l.bestE1rm84d, targetKg: l.targetKg, targetBasis: l.targetBasis })),
          })
        : null,
    [dash],
  )
  const heat = useMemo(() => {
    if (!balance || balance.status !== 'ok') return undefined
    const max = Math.max(0, ...BODY_REGIONS.map((id) => balance.regions[id].weeklySets ?? 0))
    if (max <= 0) return undefined
    return Object.fromEntries(BODY_REGIONS.map((id) => [id, (balance.regions[id].weeklySets ?? 0) / max])) as Record<BodyRegionId, number>
  }, [balance])
  const focus = useMemo(() => (areas ? focusIntensities(areas) : undefined), [areas])
  const ok = balance?.status === 'ok'
  const sel = selection && balance ? balance.regions[selection.id] : null
  const weak = balance && ok ? weakest(balance.regions) : []
  const mostTrained = balance && ok
    ? BODY_REGIONS.map((id) => balance.regions[id])
        .filter((r) => (r.weeklySets ?? 0) > 0)
        .sort((a, b) => (b.weeklySets ?? 0) - (a.weeklySets ?? 0))
        .slice(0, 3)
    : []
  const rows = balance ? [...BODY_REGIONS].sort((a, b) => ORDER[balance.regions[a].tone] - ORDER[balance.regions[b].tone] || REGION_INFO[a].label.localeCompare(REGION_INFO[b].label)) : []
  const anyFocus = focus ? Object.values(focus).some((f) => f.intensity > 0) : false

  const title = mode === 'balance' ? (ok ? `${balance!.weeksUsed}-week muscle balance` : 'Muscle balance') : mode === 'heat' ? 'Where your training lands' : 'Tendon focus'
  const subtitle =
    mode === 'balance'
      ? ok
        ? `See how your sets were distributed over the last ${balance!.weeksUsed} full weeks.`
        : 'Log two or more weeks of training to see muscle balance.'
      : mode === 'heat'
        ? ok
          ? `Average weekly sets over the last ${balance!.weeksUsed} full weeks. Primary muscles count 1 set and secondary muscles count ½.`
          : 'Log two or more weeks of training to see where your work lands.'
        : 'Tendon and connective-tissue load in the last 7 days, relative to your busiest area.'

  return (
    <section aria-label="Body heat map" className="space-y-3">
      <div className="mx-auto flex w-full max-w-xs rounded-full bg-surface-2 p-1 shadow-[inset_0_0_0_1px_var(--card-border)]" role="radiogroup" aria-label="Figure">
        {(['male', 'female'] as const).map((f) => (
          <button key={f} type="button" role="radio" aria-checked={figure === f} tabIndex={figure === f ? 0 : -1} onKeyDown={moveRadioFocus} onClick={() => void setFigurePref(f)} className={cx('flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-semibold transition-colors', figure === f ? 'bg-text text-bg shadow-sm' : 'text-text-2 hover:text-text')}>
            {f === 'male' ? <MaleGlyph /> : <FemaleGlyph />}
            {f === 'male' ? 'Male' : 'Female'}
          </button>
        ))}
      </div>
      <div className="flex w-full gap-1 rounded-2xl bg-surface-2 p-1" role="radiogroup" aria-label="Heat map">
        {modes.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={mode === m} tabIndex={mode === m ? 0 : -1} onKeyDown={moveRadioFocus} onClick={() => { setMode(m); setSelection(null) }} className={cx('min-h-11 min-w-0 flex-1 rounded-xl px-2 text-[15px] font-semibold leading-tight', mode === m ? 'bg-surface text-text shadow-sm' : 'text-text-2 hover:text-text')}>
            {MODE_LABEL[m]}
          </button>
        ))}
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,460px)_1fr] lg:items-start">
        <div className="rounded-3xl border border-[var(--card-border)] bg-surface p-3.5 shadow-[var(--shadow)] lg:sticky lg:top-4">
          <h2 className="text-[22px] font-bold leading-tight">{title}</h2>
          <p className="mt-0.5 text-[13px] text-text-2">{subtitle}</p>
          <div className="mt-3 rounded-2xl bg-[radial-gradient(ellipse_at_top,var(--surface)_35%,var(--body-panel)_100%)] px-1 pb-2 pt-1">
            <BodyHeatMap figure={figure} mode={mode} balance={balance?.regions} heat={heat} focus={focus} selected={selection?.id} onSelect={ok ? selectFromMap : undefined} />
            <div className="-mt-1 grid grid-cols-2 text-center" aria-hidden>
              <span className="mx-auto rounded-full bg-surface-2 px-3 py-0.5 text-[12px] font-semibold text-text-2">Front</span>
              <span className="mx-auto rounded-full bg-surface-2 px-3 py-0.5 text-[12px] font-semibold text-text-2">Back</span>
            </div>
          </div>
          {mode === 'balance' ? (
            <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 min-[390px]:grid-cols-4" data-testid="balance-legend">
              {LEGEND.map((l) => (
                <li key={l.tone} className="flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-0.5">
                  <span className={cx('mt-0.5 inline-block size-4 shrink-0 rounded-[5px] ring-1 ring-[var(--body-outline)]/50', SWATCH[l.tone])} aria-hidden />
                  <span className="leading-tight">
                    <span className="block text-[13px] font-semibold">{l.label}</span>
                    <span className="block text-[11px] text-text-3">{l.sub}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : mode === 'heat' ? (
            <div className="mt-3 flex items-center gap-2 text-[12px] text-text-2" data-testid="heat-legend">
              <span>Less</span>
              <span className="h-2.5 flex-1 rounded-full bg-gradient-to-r from-[var(--hm-0)] via-[var(--hm-2)] to-[var(--hm-4)] shadow-[inset_0_0_0_1px_var(--body-outline)]" aria-hidden />
              <span>More</span>
            </div>
          ) : (
            <div className="mt-3 space-y-1.5" data-testid="focus-legend">
              <div className="flex items-center gap-2 text-[12px] text-text-2">
                <span>Less</span>
                <span className="h-2.5 flex-1 rounded-full bg-gradient-to-r from-[var(--heat-1)] via-[var(--heat-2)] to-[var(--heat-3)] shadow-[inset_0_0_0_1px_var(--body-outline)]" aria-hidden />
                <span>More</span>
              </div>
              <p className="text-[12px] text-text-3">
                <span className="mr-1 inline-block size-3 rounded-full border-[1.5px] border-dashed border-[var(--heat-flag)] align-middle" aria-hidden /> symptom flag
              </p>
              {!anyFocus ? <p className="text-[13px] text-text-2">No logged sets in the last 7 days yet.</p> : null}
            </div>
          )}
          {mode !== 'focus' && ok ? (
            <p className="mt-3 flex items-center justify-center gap-1.5 text-[13px] italic text-text-2"><Icon name="hand" size={15} /> Tap a region for details</p>
          ) : null}
        </div>

        <div className="min-w-0 space-y-3">
          {mode === 'balance' && weak.length ? (
            <div className="card p-0" data-testid="weakest-areas">
              <h3 className="px-4 pb-1 pt-3 text-[18px] font-bold">Weakest areas</h3>
              <ul className="divide-y divide-[var(--line)]">
                {weak.map((r, i) => (
                    <li key={r.region}>
                      <button type="button" onClick={() => selectFromMap(r.region)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2">
                        <span className="size-14 shrink-0 overflow-hidden rounded-xl bg-[var(--body-panel)] ring-1 ring-[var(--card-border)]">
                          <BodyHeatMap figure={figure} mode="balance" thumbnail={{ region: r.region, tone: r.tone }} className="isolate block size-full" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[16px] font-semibold">{REGION_INFO[r.region].label}</span>
                          <span className="block truncate text-[12px] text-text-2">{r.weeklySets !== null ? `${r.weeklySets} sets/week · typical ${r.range[0]}–${r.range[1]}` : ''}</span>
                        </span>
                        <span className={cx('shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold', r.tone === 'red' ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn')}>
                          {r.tone === 'red' ? (i === 0 ? 'Weakest' : 'Very low') : r.reasons.some((x) => /%/.test(x)) ? 'Uneven' : 'Low'}
                        </span>
                        <Icon name="chevronRight" size={16} className="shrink-0 text-text-3" />
                      </button>
                    </li>
                ))}
              </ul>
            </div>
          ) : null}

          {mode === 'heat' && mostTrained.length ? (
            <div className="card p-0" data-testid="most-trained">
              <h3 className="px-4 pb-1 pt-3 text-[18px] font-bold">Most trained</h3>
              <ul className="divide-y divide-[var(--line)]">
                {mostTrained.map((r) => (
                  <li key={r.region}>
                    <button type="button" onClick={() => selectFromMap(r.region)} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-surface-2">
                      <span className="text-[15px] font-semibold">{REGION_INFO[r.region].label}</span>
                      <span className="num text-[13px] text-text-2">{r.weeklySets} sets/week</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {mode !== 'focus' && balance && balance.lifts.some((l) => l.ratio !== null) ? (
            <div className="rounded-2xl border border-[var(--card-border)] bg-surface p-3">
              <p className="text-[13px] font-semibold text-text-2">Strength vs target (recent estimated max)</p>
              <ul className="mt-2 grid grid-cols-3 gap-2">
                {balance.lifts.map((l) => (
                  <li key={l.lift} className="min-w-0 rounded-xl bg-surface-2/70 px-2 py-2 text-center">
                    <span className="flex items-center justify-center gap-1.5 text-[13px] font-semibold"><span className={cx('inline-block size-2.5 rounded-full', SWATCH[l.tone])} aria-hidden />{LIFT_NAME[l.lift]}</span>
                    <span className="num block text-[18px] font-bold">{l.ratio !== null ? `${Math.round(l.ratio * 100)}%` : '—'}</span>
                    <span className="num block truncate text-[11px] text-text-3">{l.currentKg !== null && l.targetKg !== null ? `${Math.round(fromKg(l.currentKg, unit))} / ${Math.round(fromKg(l.targetKg, unit))} ${unit}` : 'No target'}</span>
                    <span className="sr-only">{TONE_LABEL[l.tone]}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {mode !== 'focus' && balance ? (
            <details className="group card p-0" open={mode === 'balance' && !weak.length}>
              <summary className="flex min-h-11 cursor-pointer items-center justify-between px-4 text-[15px] font-semibold">All muscles<Icon name="chevronDown" size={16} className="text-text-3 transition-transform group-open:rotate-180" /></summary>
              <ul className="divide-y divide-[var(--line)] border-t border-[var(--line)]" aria-label="Muscle balance by region">
                {rows.map((id) => {
                  const r = balance.regions[id]
                  const open = selection?.id === id && selection.source === 'list'
                  return (
                    <li key={id}>
                      <button type="button" aria-expanded={open} onClick={() => setSelection(open ? null : { id, source: 'list' })} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2">
                        <span className={cx('inline-block size-3.5 shrink-0 rounded-sm ring-1 ring-[var(--body-outline)]/60', SWATCH[r.tone])} aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-semibold">{REGION_INFO[id].label}{r.weakSpot ? <span className="ml-1 text-[12px] font-semibold text-text-2">· sticking-point note</span> : null}</span>
                          <span className="num block text-[12px] text-text-2">{r.weeklySets !== null ? `${r.weeklySets} sets/week · typical ${r.range[0]}–${r.range[1]}` : 'No data yet'}</span>
                        </span>
                        <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold', r.tone === 'red' ? 'bg-bad-soft text-bad' : r.tone === 'yellow' ? 'bg-warn-soft text-warn' : r.tone === 'green' ? 'bg-good-soft text-good' : 'bg-surface-2 text-text-2')}>{TONE_LABEL[r.tone]}</span>
                      </button>
                      {open ? (
                        <ul className="list-disc space-y-0.5 px-4 pb-3 pl-11 text-[13px] text-text-2">
                          {r.reasons.map((x) => <li key={x}>{x}</li>)}
                        </ul>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </details>
          ) : null}
          {mode === 'focus' ? focusList : null}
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
              {sel.reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          </>
        ) : sel && mode === 'heat' ? (
          <p className="text-[15px] text-text-2">{sel.weeklySets} sets per week on average</p>
        ) : null}
      </Sheet>
    </section>
  )
}
