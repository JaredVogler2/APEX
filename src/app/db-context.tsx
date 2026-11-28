import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { openDb, type ApexDB, type DbMode } from '../data/db'
import { readMode, writeMode } from '../data/mode'
import { ctxFor, type Actor, type RepoCtx } from '../data/repo'
import { getProfile } from '../data/repositories/profile'
import { getSetting, setSetting } from '../data/repositories/settings'
import type { SettingDef } from '../data/settings'
import { onTabMessage, postTabMessage } from '../data/tabs'
import type { Profile } from '../data/records'

interface DbState {
  db: ApexDB
  mode: DbMode
  /** Set when another tab upgraded the schema or the connection failed. */
  connectionProblem: string | null
  switchMode: (mode: DbMode) => void
  ctx: (actor?: Actor) => RepoCtx
}

const Ctx = createContext<DbState | null>(null)

export function DbProvider({
  children,
  initialMode,
}: {
  children: ReactNode
  initialMode?: DbMode
}) {
  const [mode, setMode] = useState<DbMode>(() => initialMode ?? readMode())
  const db = useMemo(() => openDb(mode), [mode])
  const [connectionProblem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    setProblem(null)
    const onVersionChange = () => {
      db.close()
      setProblem('APEX was updated in another tab. Reload to continue — your data is safe.')
      return false
    }
    db.on('versionchange', onVersionChange)
    db.open().catch((e: unknown) => {
      const name = (e as { name?: string })?.name
      setProblem(
        name === 'VersionError'
          ? 'This device has data from a newer version of APEX. Reload to get the latest version.'
          : 'Local storage is unavailable. Private browsing or blocked site data can prevent APEX from saving.',
      )
    })
    return () => {
      db.on('versionchange').unsubscribe(onVersionChange)
      db.close()
    }
  }, [db])

  useEffect(
    () =>
      onTabMessage((m) => {
        if (m.type === 'mode-changed' && m.mode !== mode) setMode(m.mode)
        if (m.type === 'data-reset') window.location.replace('/')
      }),
    [mode],
  )

  const switchMode = useCallback((next: DbMode) => {
    writeMode(next)
    setMode(next)
    postTabMessage({ type: 'mode-changed', mode: next })
  }, [])

  const value = useMemo<DbState>(
    () => ({
      db,
      mode,
      connectionProblem,
      switchMode,
      ctx: (actor: Actor = 'user') => ctxFor(db, actor),
    }),
    [db, mode, connectionProblem, switchMode],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useDb(): DbState {
  const v = useContext(Ctx)
  if (!v) throw new Error('useDb outside DbProvider')
  return v
}

/** Live setting value with a typed setter. Returns the default while loading. */
export function useSetting<T>(def: SettingDef<T>): [T, (v: T) => Promise<void>] {
  const { db, ctx } = useDb()
  const value = useLiveQuery(() => getSetting(db, def), [db, def.key], def.default)
  const set = useCallback((v: T) => setSetting(ctx(), def, v), [ctx, def])
  return [value, set]
}

/** undefined = loading, null = no profile yet. */
export function useProfile(): Profile | null | undefined {
  const { db } = useDb()
  return useLiveQuery(async () => (await getProfile(db)) ?? null, [db])
}
