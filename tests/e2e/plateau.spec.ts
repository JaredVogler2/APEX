import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

const DAY = 86_400_000

/**
 * Seeds a synthetic, clearly stalled bench history straight into the browser's database: twelve
 * weeks, two sessions a week, the same 3 × 5 at 100 kg (RIR 2) every time.
 */
async function seedStalledBench(page: Page) {
  const now = Date.now()
  const sessions: Record<string, unknown>[] = []
  const sets: Record<string, unknown>[] = []
  for (let i = 0; i < 24; i++) {
    const at = now - Math.round((23 - i) * 3.5 * DAY) - 2 * 3_600_000
    const localDate = new Date(at).toISOString().slice(0, 10)
    const sid = `seed-session-${String(i).padStart(2, '0')}`
    sessions.push({
      id: sid, createdAt: at, updatedAt: at, source: 'user', rev: 1, deletedAt: null, tz: 'UTC', localDate,
      status: 'completed', kind: 'freeform', title: 'Bench session', programId: null, planEstimateSec: null,
      startedAt: at, endedAt: at + 45 * 60_000, timeBudgetMin: 50, pauses: [], restTimer: null, activeSlotId: null,
      endReason: 'completed', readinessId: null,
    })
    for (let k = 0; k < 3; k++) {
      const t = at + (k + 1) * 4 * 60_000
      sets.push({
        id: `seed-set-${String(i).padStart(2, '0')}-${k}`, opId: `seed-op-${i}-${k}`, createdAt: t, updatedAt: t, source: 'user', rev: 1,
        deletedAt: null, tz: 'UTC', localDate, sessionId: sid, slotId: `seed-slot-${i}`, exerciseId: 'bench-press', equipmentId: null,
        setType: 'working', side: 'both', loadKg: 100, entered: { value: 100, unit: 'kg' }, reps: 5, failedReps: 0, completed: true,
        completedAt: t, durationSec: null, durationMeasured: false, rir: 2, rpe: null, tempo: null, isometricAngle: null, romNote: null,
        standard: { pause: 'paused', gear: 'raw' }, verification: 'none', loadConvention: 'total', stickingPoint: null,
        techniqueNote: null, painScore: null, painRegion: null, note: null, bandLabel: null, assistanceKg: null,
        bodyMassKg: null, restBeforeSec: null, startedAt: null,
      })
    }
  }
  await page.evaluate(
    async ({ sessions, sets }) => {
      const req = indexedDB.open('apex')
      const db: IDBDatabase = await new Promise((res, rej) => {
        req.onsuccess = () => res(req.result)
        req.onerror = () => rej(req.error)
      })
      await new Promise<void>((res, rej) => {
        const tx = db.transaction(['sessions', 'sets'], 'readwrite')
        for (const s of sessions) tx.objectStore('sessions').put(s)
        for (const s of sets) tx.objectStore('sets').put(s)
        tx.oncomplete = () => res()
        tx.onerror = () => rej(tx.error)
      })
      db.close()
    },
    { sessions, sets },
  )
}

/** Saved decisions; one that was undone stays in the database, marked as deleted. */
async function interventions(page: Page): Promise<{ status: string; kind: string }[]> {
  return page.evaluate(async () => {
    const req = indexedDB.open('apex')
    const db: IDBDatabase = await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const rows = await new Promise<{ status: string; kind: string; deletedAt: number | null }[]>((res) => {
      const r = db.transaction('interventions').objectStore('interventions').getAll()
      r.onsuccess = () => res(r.result)
    })
    db.close()
    return rows.filter((x) => x.deletedAt === null)
  })
}

test.describe('plateau check', () => {
  test('new athlete: every lift says not enough data, nothing is guessed', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/progress/plateau')
    await expect(page.getByRole('heading', { name: 'Plateau check', level: 1 })).toBeVisible()
    await expect(page.getByText('Not enough data')).toHaveCount(3)
    await expect(page.getByText('Possible causes', { exact: true })).toHaveCount(0)
  })

  test('a stalled lift: why, causes with evidence, accept / stop / not now', async ({ page }) => {
    await onboardSkipping(page)
    await seedStalledBench(page)
    await page.goto('/progress/plateau')
    const bench = page.getByRole('region', { name: 'Bench press' })
    await expect(page.getByTestId('plateau-headline-bench')).toHaveText(/^No clear gain for about \d+ weeks\.$/)
    await bench.getByText('Why this was flagged').click()
    await expect(bench.getByText(/^Typical estimated max in the last 4 weeks: \d+ lb/)).toBeVisible()
    await expect(bench.getByRole('button', { name: /Open workout from/ }).first()).toBeVisible()
    await bench.getByText('Possible causes', { exact: true }).click()
    await expect(bench.getByText('How to check safely:').first()).toBeVisible()
    await expect(bench.getByText(/Evidence (for|against)/).first()).toBeVisible()

    const rec = page.getByTestId('plateau-recommended-bench')
    await expect(rec).toBeVisible()
    // What it costs, how it is judged and when.
    await expect(rec).toContainText('It takes the place of')
    await expect(rec).toContainText(/Success: .*Next look: /)
    const title = rec.getByRole('heading')
    const firstTitle = (await title.textContent())!.trim()

    // "Not now" records a preference only; a different option comes first next. Undo takes the no back.
    await rec.getByRole('button', { name: 'Not now' }).click()
    await expect(page.getByText('Okay. APEX looks for something else.')).toBeVisible()
    await expect(title).not.toHaveText(firstTitle)
    expect((await interventions(page)).map((i) => i.status)).toEqual(['rejected'])
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(title).toHaveText(firstTitle)
    await rec.getByRole('button', { name: 'Not now' }).click()
    await expect(title).not.toHaveText(firstTitle)

    // Accept → an active, reviewable change; one at a time.
    await rec.getByRole('button', { name: 'Try it' }).click()
    await expect(page.getByText(/Started\. APEX checks it again on/)).toBeVisible()
    const active = page.getByTestId('plateau-active-bench')
    await expect(active).toContainText('Trying this now')
    await expect(active).toContainText(/next look \w+/)
    expect((await interventions(page)).map((i) => i.status).sort()).toEqual(['active', 'rejected'])
    await page.getByRole('button', { name: 'Stop this change' }).click()
    await expect(page.getByText('Stopped. Your plan is as it was.')).toBeVisible()
    await expect(page.getByTestId('plateau-recommended-bench')).toBeVisible()

    // A lighter week: its workouts aren't judged, and the plan really gets lighter.
    await page.getByRole('button', { name: 'Take a lighter week' }).click()
    await expect(page.getByTestId('plateau-headline-bench')).toContainText('Lighter week')
    await page.goto('/train/plan')
    await expect(page.getByTestId('plan-slot-1')).toContainText(/lighter week/i)
    await page.goto('/progress/plateau')
    await page.getByRole('button', { name: 'End it now' }).click()
    await expect(page.getByTestId('plateau-headline-bench')).toContainText('No clear gain for about')

    await expectNoHorizontalOverflow(page, '/progress/plateau')
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })

  test('lift detail and progress show the status and link to the check', async ({ page }) => {
    await onboardSkipping(page)
    await seedStalledBench(page)
    await page.goto('/progress')
    await expect(page.getByTestId('holding-back').getByRole('heading', { name: /bench press/i }).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /^Bench press/ })).toContainText('Potential plateau')
    await page.goto('/progress/lift/bench')
    await expect(page.getByTestId('lift-plateau-status')).toContainText('Potential plateau')
    await page.getByTestId('lift-plateau-status').click()
    await expect(page.getByRole('heading', { name: 'Plateau check', level: 1 })).toBeVisible()
    // The coach tab tells the same story in the same words, and leads here too.
    const headline = (await page.getByTestId('plateau-headline-bench').innerText()).replace(/\.$/, '').toLowerCase()
    await page.goto('/coach')
    await expect(page.getByRole('heading', { name: new RegExp(`^Bench press: ${headline}$`) })).toBeVisible()
    await page.getByRole('button', { name: 'Open the plateau check' }).first().click()
    await expect(page.getByRole('heading', { name: 'Plateau check', level: 1 })).toBeVisible()
  })
})
