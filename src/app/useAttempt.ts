import { useCallback, useRef } from 'react'
import { RepoError } from '../data/errors'
import { useToast, type ToastInput } from '../ui/Toast'

/**
 * Runs a change behind a button. Says what happened, offers Undo when the change returns a way back,
 * and says why when it can't be made: a tap must never do nothing without a word. A second tap while
 * the first is being stored belongs to the first.
 */
export function useAttempt() {
  const toast = useToast()
  const running = useRef(false)
  return useCallback(
    async (run: () => Promise<unknown>, done?: string, opts: { tone?: NonNullable<ToastInput['tone']>; failed?: string } = {}): Promise<boolean> => {
      if (running.current) return false
      running.current = true
      try {
        const undo = await run()
        if (done) toast({ message: done, ...(opts.tone ? { tone: opts.tone } : {}), ...(typeof undo === 'function' ? { action: { label: 'Undo', run: undo as () => Promise<void> } } : {}) })
        return true
      } catch (e) {
        toast({ message: e instanceof RepoError ? e.userMessage : (opts.failed ?? 'That didn’t work. Try again.'), tone: 'bad' })
        return false
      } finally {
        running.current = false
      }
    },
    [toast],
  )
}
