import { afterEach, describe, expect, it, vi } from 'vitest'
import { acquireWorkoutLock, holdsWorkout, withWorkout } from './tabs'

/** One lock, as the browser gives it to one tab at a time. */
function fakeLocks() {
  let release: ((stolen: boolean) => void) | null = null
  return {
    async request(_name: string, options: { steal?: boolean }, run: (lock: object | null) => Promise<void> | undefined) {
      if (release && !options.steal) return run(null)
      release?.(true)
      const lost = new Promise<never>((_, reject) => {
        release = (stolen) => {
          release = null
          if (stolen) reject(new DOMException('stolen', 'AbortError'))
        }
      })
      const done = run({})
      await Promise.race([done, lost])
      release?.(false)
    },
  }
}
const elsewhere = (locks: ReturnType<typeof fakeLocks>) => {
  let leave = () => {}
  void locks.request('apex-active-workout', {}, () => new Promise<void>((done) => (leave = done)))
  return () => leave()
}

describe('the workout this tab may change', () => {
  afterEach(() => vi.unstubAllGlobals())
  const start = () => {
    const locks = fakeLocks()
    vi.stubGlobal('navigator', { locks })
    vi.stubGlobal('BroadcastChannel', undefined)
    return locks
  }

  it('is this tab’s from the moment it is granted until it is given back', async () => {
    start()
    expect(holdsWorkout('w1')).toBe(false)
    const lock = await acquireWorkoutLock('w1')
    expect(holdsWorkout('w1')).toBe(true)
    expect(holdsWorkout('w2')).toBe(false)
    lock!.release()
    expect(holdsWorkout('w1')).toBe(false)

    const screen = new AbortController()
    // The browser takes a moment to pass a lock on.
    await vi.waitFor(async () => expect(await acquireWorkoutLock('w1', { signal: screen.signal })).not.toBeNull())
    expect(holdsWorkout('w1')).toBe(true)
    screen.abort()
    expect(holdsWorkout('w1')).toBe(false)
  })

  it('is lost when another tab takes it over', async () => {
    const locks = start()
    const lost = vi.fn()
    await acquireWorkoutLock('w1', { onLost: lost })
    void locks.request('apex-active-workout', { steal: true }, () => new Promise<void>(() => {}))
    await vi.waitFor(() => expect(lost).toHaveBeenCalledOnce())
    expect(holdsWorkout('w1')).toBe(false)
  })

  it('takes a workout whose screen was left for one change, and gives it back', async () => {
    start()
    const seen: boolean[] = []
    await withWorkout('w1', async () => void seen.push(holdsWorkout('w1')))
    expect(seen).toEqual([true])
    expect(holdsWorkout('w1')).toBe(false)
    await expect(withWorkout('w1', () => Promise.reject(new Error('no')))).rejects.toThrow('no')
    expect(holdsWorkout('w1')).toBe(false)
  })

  it('makes no change to a workout another tab has open', async () => {
    const locks = start()
    const leave = elsewhere(locks)
    const change = vi.fn(async () => {})
    await expect(withWorkout('w1', change)).rejects.toMatchObject({ userMessage: 'This workout is open in another tab. Make the change there.' })
    expect(change).not.toHaveBeenCalled()
    leave()
    await vi.waitFor(async () => {
      await withWorkout('w1', change)
      expect(change).toHaveBeenCalledOnce()
    })
  })
})
