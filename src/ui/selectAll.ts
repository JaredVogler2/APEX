import type { FocusEvent } from 'react'

/**
 * Marks the whole number when its field is opened, so the first digit typed replaces it. Done once more
 * when the tap is over, because some browsers set the cursor only then.
 */
export function selectAll(e: FocusEvent<HTMLInputElement>) {
  const input = e.currentTarget
  const { value } = input
  input.select()
  setTimeout(() => {
    if (document.activeElement === input && input.value === value && input.selectionStart === input.selectionEnd) input.select()
  })
}
