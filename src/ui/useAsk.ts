import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Points at the field that still needs something: puts the cursor there and brings the field with
 * its message into view, so it can be filled at once. Mark a field with `data-field`; show its
 * message while `asked` names it.
 */
export function useAsk<T extends string, E extends HTMLElement = HTMLDivElement>() {
  const area = useRef<E>(null)
  // A new object each time: asking for the same field again brings it back into view.
  const [at, setAt] = useState<{ field: T } | null>(null)
  const ask = useCallback((field: T | null) => {
    setAt(field ? { field } : null)
    if (!field) return
    // Within the tap: phones open the keyboard only then.
    const el = area.current?.querySelector(`[data-field="${field}"]`)
    const target = el?.querySelector<HTMLElement>('input, select, textarea') ?? el?.querySelector('button')
    target?.focus({ preventScroll: true })
  }, [])
  // The message only stands there after the next render. In a long group it is what has to be seen.
  useEffect(() => {
    const el = at && area.current?.querySelector(`[data-field="${at.field}"]`)
    if (el) (el.querySelector('[role="alert"]') ?? el).scrollIntoView({ block: 'center' })
  }, [at])
  return { area, asked: at?.field ?? null, ask }
}
