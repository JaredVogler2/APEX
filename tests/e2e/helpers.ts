import { expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

/** Completes onboarding with every optional step skipped. */
export async function onboardSkipping(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByRole('button', { name: 'Continue' }).click() // goal (default APEX)
  await page.getByRole('button', { name: 'Skip for now' }).click() // about
  await page.getByRole('button', { name: 'Skip for now' }).click() // lifts
  await page.getByRole('button', { name: 'Continue' }).click() // equipment
  await page.getByRole('button', { name: 'Start training' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()
}

export async function onboardWithLifts(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Body weight (lb)').fill('198')
  await page.getByRole('button', { name: '1–3 years' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Weight (lb)').nth(1).fill('245')
  await page.getByLabel('Reps').nth(1).fill('5')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('Bench press 245×5')).toBeVisible()
  await page.getByRole('button', { name: 'Start training' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()
}

/** Waits until the offline copy is in charge. It is a 7 MB download, so a busy machine needs a while. */
export async function offlineReady(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const r = await navigator.serviceWorker.getRegistration()
          return { controlled: !!navigator.serviceWorker.controller, installing: r?.installing?.state, waiting: r?.waiting?.state, active: r?.active?.state }
        }),
      { timeout: 25_000 },
    )
    .toMatchObject({ controlled: true })
}

/** Asserts the page has no horizontal overflow; names the widest offending elements if it does. */
export async function expectNoHorizontalOverflow(page: Page, where = page.url()): Promise<void> {
  const report = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const overflow = document.documentElement.scrollWidth - vw
    const offenders: string[] = []
    if (overflow > 0) {
      const bad = Array.from(document.body.querySelectorAll<HTMLElement>('*')).filter((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.right > vw + 0.5 &&
          r.width > 0 &&
          getComputedStyle(el).position !== 'fixed' &&
          !el.closest('nav, [aria-live]')
        )
      })
      // Keep the innermost offenders (elements that do not contain another offender).
      for (const el of bad.filter((e) => !bad.some((o) => o !== e && e.contains(o))).slice(0, 6)) {
        const r = el.getBoundingClientRect()
        const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)
        offenders.push(
          `${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ').slice(0, 3).join('.')} right=${Math.round(r.right)} "${label}"`,
        )
      }
    }
    return { overflow, offenders }
  })
  expect(
    report.overflow,
    `horizontal overflow at ${where}: ${report.offenders.join(' | ')}`,
  ).toBeLessThanOrEqual(0)
}

/** One goal in a list, by its name. */
export const goalRow = (page: Page, title: string | RegExp) => page.getByTestId('goal-row').filter({ hasText: title })

/** The sets already logged for the exercise on screen, in the order they were done. */
export const loggedSets = (page: Page) => page.getByRole('list', { name: /^Sets of / }).getByRole('button', { name: /logged\. Edit$/ })

const DAY = 86_400_000

export interface SeedSet {
  exerciseId: string
  loadKg?: number
  reps?: number
  holdSec?: number
  side?: 'both' | 'left' | 'right'
  rir?: number
  setType?: string
  loadConvention?: string
  standard?: Record<string, unknown>
  painScore?: number
}
export interface SeedWorkout {
  daysAgo: number
  sets: SeedSet[]
  title?: string
  dayKey?: string
  /** Minutes from start to finish. */
  minutes?: number
  /** Minutes from one set to the next (1 when left out). */
  every?: number
}

/** Twelve weeks, two workouts each: the bench press stays at 100 kg while squat and deadlift go up. */
export const stalledBench = (): SeedWorkout[] =>
  Array.from({ length: 24 }, (_, i) => {
    const week = Math.floor(i / 2)
    const main =
      i % 2 === 0
        ? { exerciseId: 'back-squat', loadKg: 120 + 2 * week, reps: 5, rir: 2, standard: { depth: 'competition', gear: 'raw' } }
        : { exerciseId: 'deadlift', loadKg: 150 + 2.5 * week, reps: 5, rir: 2, standard: { gear: 'raw', straps: false } }
    const bench = { exerciseId: 'bench-press', loadKg: 100, reps: 5, rir: 2, standard: { pause: 'paused', gear: 'raw' } }
    return { daysAgo: Math.round((23 - i) * 3.5) + 1, title: 'Upper and lower', sets: [bench, bench, bench, main, main, main] }
  })

/** Finished workouts in the athlete's own database, as if they had been logged on those days (UTC). */
export async function seedWorkouts(page: Page, workouts: SeedWorkout[]): Promise<void> {
  const meta = (id: string, at: number) => ({ id, createdAt: at, updatedAt: at, source: 'user', rev: 1, deletedAt: null, tz: 'UTC' })
  const dateOf = (at: number) => new Date(at).toISOString().slice(0, 10)
  const sessions = workouts.map((w, i) => {
    // Always finished by now, and never past midnight.
    const startedAt = Math.floor((Date.now() - w.daysAgo * DAY) / DAY) * DAY + 60_000
    return {
      ...meta(`seed-session-${i}`, startedAt),
      localDate: dateOf(startedAt),
      status: 'completed',
      kind: 'freeform',
      title: w.title ?? 'Workout',
      programId: null,
      ...(w.dayKey ? { dayKey: w.dayKey } : {}),
      planEstimateSec: null,
      startedAt,
      endedAt: startedAt + (w.minutes ?? 45) * 60_000,
      timeBudgetMin: 50,
      pauses: [],
      restTimer: null,
      activeSlotId: null,
      endReason: 'completed',
      readinessId: null,
    }
  })
  const sets = workouts.flatMap((w, i) =>
    w.sets.map((s, n) => {
      const session = sessions[i]!
      const at = session.startedAt + (n + 1) * (w.every ?? 1) * 60_000
      const id = `${session.id}-${n}`
      const timed = s.holdSec !== undefined
      return {
        ...meta(id, at),
        opId: `op-${id}`,
        localDate: session.localDate,
        sessionId: session.id,
        slotId: `slot-${session.id}-${s.exerciseId}`,
        exerciseId: s.exerciseId,
        equipmentId: null,
        order: n,
        setType: s.setType ?? (timed ? 'timed' : 'working'),
        side: s.side ?? 'both',
        loadConvention: s.loadConvention ?? (s.loadKg === undefined ? 'none' : 'total'),
        loadKg: s.loadKg ?? null,
        entered: s.loadKg === undefined ? null : { value: s.loadKg, unit: 'kg' },
        assistanceKg: null,
        bodyMassKg: null,
        bandLabel: null,
        reps: timed ? null : (s.reps ?? 8),
        failedReps: 0,
        completed: true,
        durationSec: s.holdSec ?? null,
        durationMeasured: timed,
        rir: timed ? null : (s.rir ?? 2),
        rpe: null,
        tempo: null,
        isometricAngle: null,
        romNote: null,
        standard: s.standard ?? null,
        verification: 'none',
        stickingPoint: null,
        techniqueNote: null,
        painScore: s.painScore ?? null,
        painRegion: null,
        note: null,
        planned: null,
        startedAt: null,
        completedAt: at,
        restBeforeSec: null,
      }
    }),
  )
  await page.evaluate(
    async (rows) => {
      const request = indexedDB.open('apex')
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(['sessions', 'sets'], 'readwrite')
          tx.oncomplete = () => resolve()
          tx.onabort = () => reject(tx.error)
          for (const s of rows.sessions) tx.objectStore('sessions').put(s)
          for (const s of rows.sets) tx.objectStore('sets').put(s)
        })
      } finally {
        db.close()
      }
    },
    { sessions, sets },
  )
}

/**
 * No accessibility rule broken on the page as it is now. Buttons fade between two colours for a
 * moment after a tap, and halfway text and background are nearly the same, so the check waits until
 * every fade has ended (loading animations never end and don't count).
 */
export async function expectAccessible(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const fades = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.all(fades.map((a) => a.finished.catch(() => null)))
  })
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
}
