import { useState, type ReactNode } from 'react'
import { cx } from './cx'
import { useToast } from './Toast'

/** A checkbox whose value is stored: shows the tap at once, and goes back if it can't be saved. */
export function SavedCheckbox({ checked, onSave, children, hint, className }: { checked: boolean; onSave: (value: boolean) => Promise<void>; children: ReactNode; hint?: string; className?: string }) {
  const toast = useToast()
  const [tapped, setTapped] = useState<boolean | null>(null)
  // The stored value has caught up with the tap.
  if (tapped !== null && tapped === checked) setTapped(null)

  async function save(value: boolean) {
    setTapped(value)
    try {
      await onSave(value)
    } catch {
      setTapped(null)
      toast({ message: 'Could not save that. Try again.', tone: 'bad' })
    }
  }

  return (
    <label className={cx('flex min-h-11 items-center gap-3 text-[14px]', className)}>
      <input type="checkbox" className="size-5 shrink-0" checked={tapped ?? checked} onChange={(e) => void save(e.target.checked)} />
      <span>
        {children}
        {hint ? <span className="block text-[13px] text-text-2">{hint}</span> : null}
      </span>
    </label>
  )
}
