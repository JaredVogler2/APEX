import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { cx } from './cx'
import { Icon } from './Icon'

export interface ToastInput {
  message: string
  tone?: 'neutral' | 'good' | 'bad' | 'warn'
  action?: { label: string; run: () => void | Promise<void> }
  durationMs?: number
}
interface ToastItem extends ToastInput {
  id: number
}

const ToastCtx = createContext<(t: ToastInput) => void>(() => {})
/** Raised: above a main button that floats over the navigation bar. */
type Placement = 'top' | 'bottom' | 'raised'
const PlacementCtx = createContext<(p: Placement) => void>(() => {})

/** Keeps toasts off a screen's main controls: at the top of the workout, above a floating Start. */
export function useToastPlacement(placement: Placement): void {
  const set = useContext(PlacementCtx)
  useEffect(() => {
    set(placement)
    return () => set('bottom')
  }, [placement, set])
}

export function useToast(): (t: ToastInput) => void {
  return useContext(ToastCtx)
}

/** Toast host with a polite live region. One toast at a time; newer replaces older. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastItem | null>(null)
  const [placement, setPlacement] = useState<Placement>('bottom')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const seq = useRef(0)
  const show = useCallback((t: ToastInput) => {
    seq.current += 1
    setToast({ ...t, id: seq.current })
  }, [])
  useEffect(() => {
    if (!toast) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(
      () => setToast(null),
      toast.durationMs ?? (toast.action ? 6000 : 3200),
    )
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [toast])
  const value = useMemo(() => show, [show])
  return (
    <ToastCtx.Provider value={value}>
      <PlacementCtx.Provider value={setPlacement}>{children}</PlacementCtx.Provider>
      <div
        aria-live="polite"
        aria-atomic="true"
        className={cx(
          'pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4',
          placement === 'top'
            ? 'top-[calc(env(safe-area-inset-top)+64px)]'
            : placement === 'raised'
              ? 'bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+92px)] lg:bottom-6'
              : 'bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom)+12px)]',
        )}
      >
        {toast ? (
          <div
            key={toast.id}
            className={cx(
              'pointer-events-auto flex min-h-12 w-full max-w-md items-center gap-3 rounded-2xl px-4 py-2.5 shadow-xl animate-sheet',
              toast.tone === 'bad' ? 'bg-bad text-white dark:text-[#111112]' : 'bg-text text-bg',
            )}
            role={toast.tone === 'bad' ? 'alert' : 'status'}
          >
            {toast.tone === 'good' ? (
              <Icon name="circleCheck" size={20} />
            ) : toast.tone === 'warn' ? (
              <Icon name="triangleExclamationPoint" size={20} />
            ) : null}
            <span className="flex-1 text-[15px] font-medium">{toast.message}</span>
            {toast.action ? (
              <button
                type="button"
                className="min-h-10 rounded-xl px-3 text-[15px] font-bold text-accent-inverse underline-offset-2 hover:underline"
                onClick={() => {
                  const a = toast.action
                  setToast(null)
                  // An Undo that fails must say so.
                  void Promise.resolve(a?.run()).catch((e: { userMessage?: string } | null) => show({ message: e?.userMessage ?? 'That didn’t work. Try again.', tone: 'bad' }))
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToastCtx.Provider>
  )
}
