import { useEffect } from 'react'

export type ThemePref = 'system' | 'light' | 'dark'

export function resolveTheme(pref: ThemePref): 'light' | 'dark' {
  if (pref !== 'system') return pref
  return typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

export function useApplyTheme(pref: ThemePref, motion: 'system' | 'reduce'): void {
  useEffect(() => {
    const apply = () => {
      const t = resolveTheme(pref)
      document.documentElement.dataset['theme'] = t
      const meta = document.querySelector('meta[name="theme-color"]:not([media])')
      if (meta) meta.setAttribute('content', t === 'dark' ? '#0b0b0c' : '#f6f6f4')
    }
    apply()
    if (pref !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [pref])
  useEffect(() => {
    if (motion === 'reduce') document.documentElement.dataset['motion'] = 'reduce'
    else delete document.documentElement.dataset['motion']
  }, [motion])
}
