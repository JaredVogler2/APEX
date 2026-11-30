import { BRAND } from '../brand'
import { cx } from './cx'

/** The same summit monogram used by the favicon and installed app. */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <img src="/icons/icon.svg" alt="" width={size} height={size} className={className} />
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

/** Wordmark with the creator signature alongside it. */
export function BrandLockup({
  size = 'lg',
  signature = true,
  tone = 'default',
  className,
}: {
  size?: 'lg' | 'sm'
  signature?: boolean
  tone?: 'default' | 'light'
  className?: string
}) {
  const lg = size === 'lg'
  return (
    <div className={cx('inline-flex max-w-full items-center gap-2.5', className)}>
      <BrandMark size={lg ? 44 : 32} className="shrink-0" />
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1 leading-none">
        <span
          className={cx(
            'wordmark',
            lg ? 'text-[32px]' : 'text-[21px]',
            tone === 'light' ? 'text-white' : 'text-text',
          )}
        >
          {BRAND.name}
        </span>
        {signature ? (
          <span
            className={cx(
              'whitespace-nowrap border-s ps-2.5 font-medium',
              lg ? 'text-[12px]' : 'text-[11px]',
              tone === 'light' ? 'border-white/25 text-slate-300' : 'border-line text-text-3',
            )}
          >
            by <CreatorLink />
          </span>
        ) : null}
      </div>
    </div>
  )
}
