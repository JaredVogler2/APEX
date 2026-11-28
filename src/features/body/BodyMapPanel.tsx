import { useMemo, useState, type ReactNode } from 'react'
import { useProfile } from '../../app/db-context'
import { useDashboard } from '../../app/useDashboard'
import { useResilience } from '../../app/useResilience'
import { BODY_REGIONS, muscleBalance, REGION_INFO, TONE_LABEL, type BalanceTone, type BodyRegionId } from '../../domain/body/muscleBalance'
import { focusIntensities, summarizeAreas } from '../../domain/resilience/groups'
import { fromKg } from '../../domain/units/mass'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Segmented } from '../../ui/primitives'
import { BodyHeatMap, type BodyHeatMode } from './BodyHeatMap'

const SWATCH: Record<BalanceTone, string> = {
  green: 'bg-[var(--heat-green)]',
  yellow: 'bg-[var(--heat-yellow)]',
  red: 'bg-[var(--heat-red)] bg-[repeating-linear-gradient(45deg,transparent_0_2px,rgb(0_0_0/0.28)_2px_3.5px)]',
  none: 'bg-[var(--body-base)]',
}
const ORDER: Record<BalanceTone, number> = { red: 0, yellow: 1, green: 2, none: 3 }
const LIFT_NAME = { bench: 'Bench', squat: 'Squat', deadlift: 'Deadlift' } as const

/**
 * Body heat map with two modes: tendon focus (where connective-tissue load landed in the last 7
 * days, with symptom flags) and muscle balance (red / yellow / green from logged sets, balance
 * ratios and sticking-point hypotheses), plus lift strength vs target.
 */
export function BodyMapPanel({ defaultMode, focusList }: { defaultMode: BodyHeatMode; focusList?: ReactNode }) {
  const [mode, setMode] = useState<BodyHeatMode>(defaultMode)
  const [selected, setSelected] = useState<BodyRegionId | null>(null)
  const dash = useDashboard()
  const res = useResilience()
  const profile = useProfile()
  const unit = profile?.unitSystem ?? 'lb'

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
  const focus = useMemo(() => (res ? focusIntensities(summarizeAreas(res.exposure, res.constraints)) : undefined), [res])
  const rows = balance ? [...BODY_REGIONS].sort((a, b) => ORDER[balance.regions[a].tone] - ORDER[balance.regions[b].tone] || REGION_INFO[a].label.localeCompare(REGION_INFO[b].label)) : []
  const sel = selected && balance ? balance.regions[selected] : null
  const anyFocus = focus ? Object.values(focus).some((f) => f.intensity > 0) : false

  return (
    <section aria-label="Body heat map" className="space-y-3">
      <Segmented
        label="Heat map"
        value={mode}
        onChange={(m) => {
          setMode(m)
          setSelected(null)
        }}
        options={[
          { value: 'focus', label: 'Tendon focus' },
          { value: 'balance', label: 'Muscle balance' },
        ]}
      />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,400px)_1fr] lg:items-start">
      <div className="rounded-2xl border border-[var(--body-outline)]/40 bg-[var(--body-panel)] p-3 shadow-[inset_0_1px_0_rgb(255_255_255/0.04)] lg:sticky lg:top-4">
        <BodyHeatMap
          mode={mode}
          balance={balance?.regions}
          focus={focus}
          selected={selected}
          onSelect={(id) => setSelected(selected === id ? null : id)}
        />
        {mode === 'focus' ? (
          <div className="mt-2 space-y-1.5" data-testid="focus-legend">
            <div className="flex items-center gap-2 text-[12px] text-text-2">
              <span>Less</span>
              <span className="h-2.5 flex-1 rounded-full bg-gradient-to-r from-[var(--heat-1)] via-[var(--heat-2)] to-[var(--heat-3)] shadow-[inset_0_0_0_1px_var(--body-outline)]" aria-hidden />
              <span>More</span>
            </div>
            <p className="text-[12px] text-text-3">
              Tendon and connective-tissue load in the last 7 days, relative to your busiest area.
              <span className="ml-1 inline-flex items-center gap-1 align-middle"><span className="inline-block size-3 rounded-full border-[1.5px] border-dashed border-[var(--heat-flag)]" aria-hidden /> symptom flag</span>
            </p>
            {!anyFocus ? <p className="text-[13px] text-text-2">No logged sets in the last 7 days yet.</p> : null}
          </div>
        ) : (
          <div className="mt-2 space-y-1.5" data-testid="balance-legend">
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-text-2">
              {(['green', 'yellow', 'red', 'none'] as const).map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <span className={cx('inline-block size-3 rounded-sm ring-1 ring-[var(--body-outline)]/60', SWATCH[t])} aria-hidden />
                  {t === 'green' ? 'Typical range' : t === 'yellow' ? 'Low, high or imbalanced' : t === 'red' ? 'Very low — weak spot' : 'No data'}
                </li>
              ))}
              <li className="flex items-center gap-1.5"><span className="inline-block size-3 rounded-sm border border-dashed border-text" aria-hidden />Sticking-point hypothesis</li>
            </ul>
            <p className="text-[12px] text-text-3">
              {balance?.status === 'ok'
                ? `From your logged sets over the last ${balance.weeksUsed} full week${balance.weeksUsed === 1 ? '' : 's'}. A training-distribution view — not muscle size or a diagnosis. Tap a muscle for details.`
                : 'Log two or more weeks of training to see muscle balance.'}
            </p>
          </div>
        )}
      </div>
      <div className="min-w-0 space-y-3">
      {mode === 'balance' && sel ? (
        <div className="rounded-2xl border border-[var(--card-border)] bg-surface p-3" aria-live="polite">
          <p className="flex items-center gap-2 font-semibold">
            <span className={cx('inline-block size-3 rounded-sm', SWATCH[sel.tone])} aria-hidden />
            {REGION_INFO[sel.region].label} · {TONE_LABEL[sel.tone]}
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[13px] text-text-2">
            {sel.reasons.map((r) => <li key={r}>{r}</li>)}
          </ul>
        </div>
      ) : null}

      {mode === 'balance' && balance ? (
        <>
          {balance.lifts.some((l) => l.ratio !== null) ? (
            <div className="rounded-2xl border border-[var(--card-border)] bg-surface p-3">
              <p className="text-[13px] font-semibold text-text-2">Strength vs target (recent estimated max)</p>
              <ul className="mt-2 grid grid-cols-3 gap-2">
                {balance.lifts.map((l) => (
                  <li key={l.lift} className="min-w-0 rounded-xl bg-surface-2/70 px-2 py-2 text-center">
                    <span className="flex items-center justify-center gap-1.5 text-[13px] font-semibold"><span className={cx('inline-block size-2.5 rounded-full', SWATCH[l.tone])} aria-hidden />{LIFT_NAME[l.lift]}</span>
                    <span className="num block text-[18px] font-bold">{l.ratio !== null ? `${Math.round(l.ratio * 100)}%` : '—'}</span>
                    <span className="num block truncate text-[11px] text-text-3">
                      {l.currentKg !== null && l.targetKg !== null ? `${Math.round(fromKg(l.currentKg, unit))} / ${Math.round(fromKg(l.targetKg, unit))} ${unit}` : 'No target'}
                    </span>
                    <span className="sr-only">{TONE_LABEL[l.tone]}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <ul className="card divide-y divide-[var(--line)] p-0" aria-label="Muscle balance by region">
            {rows.map((id) => {
              const r = balance.regions[id]
              const open = selected === id
              return (
                <li key={id}>
                  <button type="button" aria-expanded={open} onClick={() => setSelected(open ? null : id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-surface-2">
                    <span className={cx('inline-block size-3.5 shrink-0 rounded-sm ring-1 ring-[var(--body-outline)]/60', SWATCH[r.tone])} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold">{REGION_INFO[id].label}{r.weakSpot ? ' ·' : ''}{r.weakSpot ? <span className="ml-1 text-[12px] font-semibold text-text-2">sticking-point note</span> : null}</span>
                      <span className="num block text-[12px] text-text-2">{r.weeklySets !== null ? `${r.weeklySets} sets/week · typical ${r.range[0]}–${r.range[1]}` : 'No data yet'}</span>
                    </span>
                    <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold', r.tone === 'red' ? 'bg-bad-soft text-bad' : r.tone === 'yellow' ? 'bg-warn-soft text-warn' : r.tone === 'green' ? 'bg-good-soft text-good' : 'bg-surface-2 text-text-2')}>{TONE_LABEL[r.tone]}</span>
                    <Icon name="chevronDown" size={16} className={cx('shrink-0 text-text-3 transition-transform', open && 'rotate-180')} />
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
        </>
      ) : null}
      {mode === 'focus' ? focusList : null}
      </div>
      </div>
    </section>
  )
}
