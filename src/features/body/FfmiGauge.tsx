/**
 * Horizontal FFMI scale (14–28) with the athlete's value and population reference ticks. Purely
 * descriptive: the text beside it carries the meaning; nothing here grades the athlete.
 */
const MIN = 14
const MAX = 28

export function FfmiGauge({ value, sex }: { value: number; sex: 'male' | 'female' | null }) {
  const pos = (v: number) => `${(Math.min(MAX, Math.max(MIN, v)) - MIN) / (MAX - MIN) * 100}%`
  const ticks: { v: number; label: string }[] = [
    ...(sex !== 'male' ? [{ v: 15.4, label: "Women's median" }] : []),
    ...(sex !== 'female' ? [{ v: 18.9, label: "Men's median" }] : []),
  ]
  return (
    <div className="pt-1" aria-hidden>
      <div className="relative h-3 rounded-full bg-gradient-to-r from-[var(--surface-3)] via-[var(--accent)] to-[var(--accent-bright)] shadow-[inset_0_0_0_1px_var(--card-border)]">
        {ticks.map((t) => (
          <span key={t.v} className="absolute top-1/2 h-5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded bg-text-2" style={{ left: pos(t.v) }} />
        ))}
        <span
          className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[var(--bg)] bg-text shadow-[0_0_0_2px_var(--accent-bright)]"
          style={{ left: pos(value) }}
        />
      </div>
      <div className="relative mt-1.5 h-4 text-[11px] text-text-3">
        {[16, 20, 24].map((v) => (
          <span key={v} className="num absolute -translate-x-1/2" style={{ left: pos(v) }}>{v}</span>
        ))}
        <span className="num absolute right-0">28+</span>
        <span className="num absolute left-0">≤14</span>
      </div>
      {ticks.length ? (
        <p className="mt-1 text-[11px] text-text-3">Ticks: {ticks.map((t) => `${t.label} ${t.v}`).join(' · ')}</p>
      ) : null}
    </div>
  )
}
