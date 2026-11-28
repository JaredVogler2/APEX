import type { CSSProperties } from 'react'
import { cx } from './cx'

/**
 * Local artwork slots (see docs/ASSETS.md). Omit the image when the slot has no artwork.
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
  ratio = '16 / 9',
  className,
}: {
  slot: string
  /** Describes the image for screen readers. */
  alt: string
  ratio?: string
  className?: string
}) {
  const url = assetUrl(slot)
  if (!url) return null
  const style: CSSProperties = { aspectRatio: ratio }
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
}
