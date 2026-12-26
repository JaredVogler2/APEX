import { useState } from 'react'

/**
 * Fills a sheet's fields in the render that opens it. In an effect they would be filled a moment later,
 * and what was typed in that moment would be lost. Nothing refills them while the sheet stays open.
 */
export function useOnOpen(open: boolean, fill: () => void): void {
  const [wasOpen, setWasOpen] = useState(false)
  if (open === wasOpen) return
  setWasOpen(open)
  if (open) fill()
}
