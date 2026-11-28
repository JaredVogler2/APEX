import { BRAND } from '../brand'
import { cx } from './cx'

/**
 * Original APEX mark: a summit chevron over a loaded bar. Colors follow the theme (charcoal tile,
 * green peak, light bar) and work at favicon sizes.
 */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className={className}>
      <defs>
        <linearGradient id="apex-peak" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7fb0ff" />
          <stop offset="1" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill="#05080d" />
      <path
        d="M17 41 L32 18 L47 41"
        fill="none"
        stroke="url(#apex-peak)"
        strokeWidth="7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M14 47 H50" stroke="#eef3fa" strokeWidth="4.5" strokeLinecap="round" />
      <rect x="11" y="41.5" width="4.5" height="11" rx="1.6" fill="#eef3fa" />
      <rect x="48.5" y="41.5" width="4.5" height="11" rx="1.6" fill="#eef3fa" />
    </svg>
  )
}

/** Intentional external link to the creator site (opens only on click; no prefetch). */
export function CreatorLink({ className }: { className?: string }) {
  return (
    <a
      href={BRAND.creatorUrl}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
      className={cx('underline-offset-2 hover:underline focus-visible:underline', className)}
    >
      {BRAND.creator}
    </a>
  )
}

/** Wordmark with optional creator signature beneath (welcome, About, desktop footer). */
export function BrandLockup({
  size = 'lg',
  signature = true,
}: {
  size?: 'lg' | 'sm'
  signature?: boolean
}) {
  const lg = size === 'lg'
  return (
    <div className="flex items-center gap-2.5">
      <BrandMark size={lg ? 40 : 28} />
      <div className="leading-none">
        <span className={cx('wordmark block text-text', lg ? 'text-[30px]' : 'text-[20px]')}>
          {BRAND.name}
        </span>
        <span
          aria-hidden
          className={cx('mt-1 block h-[3px] rounded-full bg-accent-bright', lg ? 'w-10' : 'w-7')}
        />
        {signature ? (
          <span
            className={cx(
              'mt-1 block font-medium tracking-wide text-text-3',
              lg ? 'text-[12px]' : 'text-[11px]',
            )}
          >
            by <CreatorLink />
          </span>
        ) : null}
      </div>
    </div>
  )
}
