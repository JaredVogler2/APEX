import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import type { IntentCall } from '../../coach/intents'
import { Button, IconButton } from '../../ui/Button'
import { Icon } from '../../ui/Icon'

const loadPanel = () => import('./AskApexPanel')
const AskApexPanel = lazy(loadPanel)
const preload = () => void loadPanel()

/**
 * Contextual one-tap coach actions for a screen. This button is tiny; the panel and the coach
 * engine load on first use (preloaded on hover, focus or press) and are mounted only while open.
 */
export function AskApex({
  intents,
  variant = 'chip',
  label = 'Ask APEX',
  autoStart = null,
  open: controlledOpen,
  onOpenChange,
  className,
}: {
  intents: IntentCall[]
  variant?: 'chip' | 'icon' | 'primary'
  label?: string
  /** Run this action as soon as the panel opens (the opening tap was the explicit request). */
  autoStart?: IntentCall | null
  open?: boolean
  onOpenChange?: (open: boolean) => void
  className?: string
}) {
  const [innerOpen, setInnerOpen] = useState(false)
  const open = controlledOpen ?? innerOpen
  const setOpen = (v: boolean) => {
    if (onOpenChange) onOpenChange(v)
    else setInnerOpen(v)
  }
  // Keyboard and screen-reader users land back on whatever opened the panel (this button, or a
  // suggestion's action — or this button if that one is gone). Layout effects run before the
  // sheet's showModal moves focus.
  const opener = useRef<HTMLElement | null>(null)
  const trigger = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (open) {
      opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    } else if (opener.current) {
      const back = opener.current.isConnected
        ? opener.current
        : trigger.current?.querySelector('button')
      back?.focus()
      opener.current = null
    }
  }, [open])
  const warm = { onPointerEnter: preload, onFocus: preload, onPointerDown: preload }
  return (
    <>
      <span ref={trigger} className="contents">
        {variant === 'icon' ? (
          <IconButton
            icon="sparkles"
            label={label}
            onClick={() => setOpen(true)}
            className={className}
            {...warm}
          />
        ) : variant === 'primary' ? (
          <Button
            variant="primary"
            icon="sparkles"
            className={className}
            onClick={() => setOpen(true)}
            {...warm}
          >
            {label}
          </Button>
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            {...warm}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border border-info/40 bg-info-soft px-4 text-[15px] font-semibold whitespace-nowrap text-info hover:brightness-105 active:scale-[0.98] ${className ?? ''}`}
          >
            <Icon name="sparkles" size={18} className="shrink-0" /> {label}
          </button>
        )}
      </span>
      {open ? (
        <Suspense fallback={null}>
          <AskApexPanel intents={intents} autoStart={autoStart} onClose={() => setOpen(false)} />
        </Suspense>
      ) : null}
    </>
  )
}
