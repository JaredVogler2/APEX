import { useCallback, useRef, useState } from 'react'

/**
 * Points at the field that still needs something: puts the cursor there, so it scrolls into view and
 * can be filled at once. Mark a field with `data-field`; show its message while `asked` names it.
 */
export function useAsk<T extends string, E extends HTMLElement = HTMLDivElement>() {
  const area = useRef<E>(null)
  const [asked, setAsked] = useState<T | null>(null)
  const ask = useCallback((field: T | null) => {
    setAsked(field)
    if (field) area.current?.querySelector<HTMLElement>(`[data-field="${field}"] :is(input, select, textarea)`)?.focus()
  }, [])
  return { area, asked, ask }
}
