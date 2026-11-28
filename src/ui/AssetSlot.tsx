import type { CSSProperties } from 'react'
import { cx } from './cx'
import { Icon } from './Icon'

/**
 * Image slots. Final artwork is produced separately (see docs/ASSETS.md): drop a file named after
 * the slot into src/assets/images/ (e.g. `exercise-bench-press.webp`) and it replaces the
 * placeholder at build time — no code change. Until then a clearly labelled placeholder renders.
 */
const FILES = import.meta.glob('../assets/images/*.{avif,webp,png,jpg,jpeg,svg}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

const EXTENSIONS = ['avif', 'webp', 'png', 'jpg', 'jpeg', 'svg'] as const

/** Slot IDs are lowercase words and dashes (exercise IDs are already in that form). */
export function assetUrl(slot: string): string | null {
  for (const ext of EXTENSIONS) {
    const url = FILES[`../assets/images/${slot}.${ext}`]
    if (url) return url
  }
  return null
}

export function AssetSlot({
  slot,
  alt,
  label,
  ratio = '16 / 9',
  className,
}: {
  slot: string
  /** Describes the final image for screen readers. */
  alt: string
  /** Short caption shown on the placeholder, e.g. "Demonstration image". */
  label: string
  ratio?: string
  className?: string
}) {
  const url = assetUrl(slot)
  const style: CSSProperties = { aspectRatio: ratio }
  if (url)
    return (
      <img
        src={url}
        alt={alt}
        style={style}
        loading="lazy"
        decoding="async"
        data-asset-slot={slot}
        className={cx('w-full rounded-2xl object-cover', className)}
      />
    )
  return (
    <div
      role="img"
      aria-label={`${alt} (placeholder)`}
      data-asset-slot={slot}
      data-asset-placeholder=""
      style={style}
      className={cx(
        'flex w-full items-center justify-center rounded-2xl border-2 border-dashed border-line bg-surface-2 text-text-3',
        className,
      )}
    >
      <span className="flex flex-col items-center gap-1 px-4 text-center">
        <Icon name="camera" size={22} />
        <span className="text-[13px] font-semibold text-text-2">{label}</span>
        <span className="text-[11px]">Image placeholder</span>
      </span>
    </div>
  )
}
