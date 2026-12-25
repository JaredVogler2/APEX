import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { cx } from './cx'
import { IconButton } from './Button'
import { sheetClosed, sheetOpened } from './openSheets'

/**
 * Bottom sheet built on the native <dialog> element (focus trapping, Escape, inert background and
 * top-layer rendering come from the platform). Closing via Escape or backdrop calls onClose.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  size = 'auto',
  dismissible = true,
  labelledBy,
  side = false,
}: {
  open: boolean
  onClose: () => void
  title?: ReactNode
  children: ReactNode
  footer?: ReactNode
  /** 'steady' keeps one height while its content changes, so nothing moves under the finger. */
  size?: 'auto' | 'tall' | 'steady' | 'full'
  dismissible?: boolean
  labelledBy?: string
  /** On wide screens, open as a right-hand side panel instead of a centered dialog. */
  side?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const d = ref.current
    if (!d || !open) return
    if (typeof d.showModal === 'function') d.showModal()
    else d.setAttribute('open', '')
    sheetOpened(d)
    // Also when the sheet goes away while it is open: closing gives the focus back to what opened it.
    return () => {
      sheetClosed(d)
      if (typeof d.close === 'function') d.close()
      else d.removeAttribute('open')
    }
  }, [open])

  useEffect(() => {
    const d = ref.current
    if (!d) return
    const onCancel = (e: Event) => {
      e.preventDefault()
      if (dismissible) onClose()
    }
    // Backdrop click is a pointer convenience; Escape (the dialog 'cancel' event) is the keyboard path.
    const onBackdrop = (e: MouseEvent) => {
      if (dismissible && e.target === d) onClose()
    }
    d.addEventListener('cancel', onCancel)
    d.addEventListener('click', onBackdrop)
    return () => {
      d.removeEventListener('cancel', onCancel)
      d.removeEventListener('click', onBackdrop)
    }
  }, [dismissible, onClose])

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : typeof title === 'string' ? title : undefined}
      className={cx(
        'm-0 mt-auto w-full max-w-none bg-transparent p-0 text-text backdrop:bg-black/45 sm:m-auto sm:max-w-lg',
        side && 'lg:my-0 lg:ml-auto lg:mr-0 lg:h-dvh lg:max-h-dvh lg:max-w-md',
        'open:animate-sheet',
      )}
    >
      {open ? (
        <div
          className={cx(
            'safe-bottom flex flex-col rounded-t-[28px] border border-line bg-surface shadow-2xl sm:rounded-[28px]',
            size === 'tall' && 'max-h-[88dvh] min-h-[60dvh]',
            size === 'steady' && 'h-[88dvh] sm:h-[42rem] sm:max-h-[92dvh]',
            size === 'full' && 'h-[94dvh]',
            size === 'auto' && 'max-h-[92dvh]',
            side && 'lg:h-full lg:max-h-none lg:rounded-none lg:rounded-l-[28px]',
          )}
        >
          <div className="flex items-center justify-between gap-2 px-5 pb-1 pt-4">
            <div className="min-w-0 text-[19px] font-bold" id={labelledBy}>
              {title}
            </div>
            {dismissible ? <IconButton icon="x" label="Close" onClick={onClose} /> : null}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          {footer ? <div className="border-t border-line px-5 py-3">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  )
}

/** Confirmation dialog for destructive or consequential actions. */
export function ConfirmSheet({
  open,
  title,
  body,
  confirmLabel,
  tone = 'primary',
  onConfirm,
  onCancel,
  busy,
}: {
  open: boolean
  title: string
  body: ReactNode
  confirmLabel: string
  tone?: 'primary' | 'danger'
  onConfirm: () => void
  onCancel: () => void
  busy?: boolean
}) {
  return (
    <Sheet open={open} onClose={onCancel} title={title}>
      <div className="pb-2 text-[15px] text-text-2">{body}</div>
      <div className="mt-4 flex flex-col gap-2">
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={cx(
            'min-h-14 rounded-2xl text-base font-semibold disabled:opacity-50',
            tone === 'danger'
              ? 'bg-bad text-white dark:text-[#111112]'
              : 'bg-accent text-on-accent',
          )}
        >
          {confirmLabel}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-12 rounded-2xl font-semibold text-text-2 hover:bg-surface-2"
        >
          Cancel
        </button>
      </div>
    </Sheet>
  )
}
