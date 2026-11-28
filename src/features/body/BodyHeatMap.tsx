import type { BalanceTone, BodyRegionId } from '../../domain/body/muscleBalance'
import { AnatomyAtlas } from './AnatomyAtlas'
import { TendonAtlas, type TendonFocus, type TendonStrength } from './TendonAtlas'
import type { Figure } from './atlas/artwork'

/**
 * Anatomical body heat map, front and back, male or female.
 *  - balance: muscles filled green / yellow / red (red is also hatched, never colour alone);
 *    a dashed outline marks a sticking-point weak-spot hypothesis.
 *  - heat: muscles shaded on a blue heat ramp by how much training they get.
 *  - focus: attachment paths shaded by relative load, with dashed outlines for symptom flags.
 * Decorative for assistive tech: the list beside it is the source of truth.
 */
export type BodyHeatMode = 'focus' | 'balance' | 'heat'

const TONE_FILL: Record<BalanceTone, string> = {
  green: '#54c675',
  yellow: '#ffc427',
  red: '#fb5850',
  none: 'transparent',
}
const HEAT = ['var(--hm-0)', 'var(--hm-1)', 'var(--hm-2)', 'var(--hm-3)', 'var(--hm-4)']
export interface BodyHeatMapProps {
  figure: Figure
  mode: BodyHeatMode
  balance?: Partial<Record<BodyRegionId, { tone: BalanceTone; weakSpot: boolean }>>
  /** Heat mode: 0–1 per region (share of the most-trained region). */
  heat?: Partial<Record<BodyRegionId, number>>
  focus?: TendonFocus
  tendonStrength?: TendonStrength
  selected?: BodyRegionId | null
  onSelect?: (id: BodyRegionId) => void
  /** Thumbnail: one view, cropped, with only this region coloured. */
  thumbnail?: { region: BodyRegionId; tone: BalanceTone }
  className?: string
}

export function BodyHeatMap(p: BodyHeatMapProps) {
  if (p.mode === 'focus') {
    return (
      <TendonAtlas
        figure={p.figure}
        focus={p.focus}
        strength={p.tendonStrength}
        className={p.className}
      />
    )
  }

  const regionFill = (
    region: BodyRegionId,
  ): { fill: string; tone: BalanceTone | 'heat' | 'plain' } => {
    const tone = p.thumbnail?.tone ?? p.balance?.[region]?.tone ?? 'none'
    if (p.mode === 'balance') return { fill: TONE_FILL[tone], tone }

    const value = p.heat?.[region] ?? 0
    if (value <= 0) return { fill: 'transparent', tone: 'plain' }
    const color = HEAT[Math.min(4, Math.floor(value * 5))]
    return { fill: `color-mix(in srgb, ${color} 80%, white)`, tone: 'heat' }
  }

  return (
    <AnatomyAtlas
      figure={p.figure}
      colorFor={regionFill}
      selected={p.selected}
      onSelect={p.thumbnail ? undefined : p.onSelect}
      weakSpot={
        p.mode === 'balance' && !p.thumbnail
          ? (region) => !!p.balance?.[region]?.weakSpot
          : undefined
      }
      thumbnail={p.thumbnail}
      className={p.className}
    />
  )
}
