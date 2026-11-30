import { expect, test, type Page } from '@playwright/test'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

const DAY = 86_400_000

async function pickTrainingDay(page: Page) {
  await page.getByRole('radio', { name: 'Deadlift + bench', exact: true }).click()
  await page.getByRole('radio', { name: '75 min' }).click()
}

/** Two independent sessions, each with one competition-standard work set per lift. */
async function seedSharedBraceLoss(page: Page, days = [8, 4], braceLoss = true) {
  const lifts = [
    { exerciseId: 'bench-press', loadKg: 92.5, standard: { pause: 'paused', gear: 'raw' } },
    { exerciseId: 'back-squat', loadKg: 110, standard: { depth: 'competition', gear: 'raw' } },
    { exerciseId: 'deadlift', loadKg: 130, standard: { gear: 'raw', straps: false } },
  ]
  const sessions = days.map((daysAgo) => {
    const at = Date.now() - daysAgo * DAY
    const localDate = new Date(at).toISOString().slice(0, 10)
    return {
      id: `brace-session-${daysAgo}`,
      createdAt: at,
      updatedAt: at,
      source: 'user',
      rev: 1,
      deletedAt: null,
      tz: 'UTC',
      localDate,
      status: 'completed',
      kind: 'freeform',
      title: 'Big Three training',
      programId: null,
      planEstimateSec: null,
      startedAt: at,
      endedAt: at + 45 * 60_000,
      timeBudgetMin: 50,
      pauses: [],
      restTimer: null,
      activeSlotId: null,
      endReason: 'completed',
      readinessId: null,
    }
  })
  const sets = sessions.flatMap((session) =>
    lifts.map(({ exerciseId, loadKg, standard }, i) => {
      const at = session.startedAt + (i + 1) * 4 * 60_000
      const id = `${session.id}-${exerciseId}`
      return {
        id,
        opId: `op-${id}`,
        createdAt: at,
        updatedAt: at,
        source: 'user',
        rev: 1,
        deletedAt: null,
        tz: 'UTC',
        localDate: session.localDate,
        sessionId: session.id,
        slotId: `slot-${id}`,
        exerciseId,
        equipmentId: null,
        setType: 'working',
        side: 'both',
        loadKg,
        entered: { value: loadKg, unit: 'kg' },
        reps: 5,
        failedReps: 0,
        completed: true,
        completedAt: at,
        durationSec: null,
        durationMeasured: false,
        rir: 2,
        rpe: null,
        tempo: null,
        isometricAngle: null,
        romNote: null,
        standard,
        verification: 'none',
        loadConvention: 'total',
        stickingPoint: null,
        braceLoss,
        techniqueNote: null,
        painScore: null,
        painRegion: null,
        note: null,
        bandLabel: null,
        assistanceKg: null,
        bodyMassKg: null,
        restBeforeSec: null,
        startedAt: null,
      }
    }),
  )
  await page.evaluate(
    async ({ sessions, sets }) => {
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
          for (const session of sessions) tx.objectStore('sessions').put(session)
          for (const set of sets) tx.objectStore('sets').put(set)
        })
      } finally {
        db.close()
      }
    },
    { sessions, sets },
  )
}

test.use({ timezoneId: 'UTC' })

test.describe('goal training priorities', () => {
  test('empty training history offers no focus to start', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/progress')
    const priorities = page.getByRole('region', { name: 'Goal training priorities' })
    await expect(priorities.getByText('No clear bottleneck yet')).toBeVisible()
    await expect(priorities.getByRole('button', { name: 'Start 4-week focus' })).toHaveCount(0)

    await page.goto('/train/plan')
    await expect(page.getByRole('heading', { name: 'Plan a session' })).toBeVisible()
    await expect(page.getByLabel('Suggested goal work', { exact: true })).toHaveCount(0)
  })

  test('supported goal work is scheduled, respects readiness and opt-out, and reaches the workout', async ({
    page,
  }) => {
    await onboardSkipping(page)
    await seedSharedBraceLoss(page)
    await page.goto('/train/plan')
    await pickTrainingDay(page)

    const suggestion = page.getByLabel('Suggested goal work', { exact: true })
    const include = suggestion.getByRole('checkbox', { name: 'Include suggested goal work' })
    const scheduled = suggestion.getByText('Scheduled for today', { exact: true })
    const slots = page.getByTestId(/^plan-slot-\d+$/)
    const mainLifts = slots.filter({ has: page.getByText('Main lift', { exact: true }) })
    const goalRationale = /Suggested goal work for /
    const goalWork = slots.filter({ hasText: goalRationale })
    await expect(suggestion.getByRole('heading', { name: 'Core bracing' })).toBeVisible()
    await expect(suggestion.getByText('Plank', { exact: true })).toBeVisible()
    await expect(include).toBeChecked()
    await expect(scheduled).toBeVisible()
    await expect(goalWork).toHaveCount(1)
    await expect(goalWork).toContainText('Plank')
    await expect(goalWork).toContainText(/Hold \d+ × \d+ s/)
    await expect(mainLifts).toHaveCount(2)
    const originalMainLifts = await mainLifts.allTextContents()

    await include.click()
    await expect(include).not.toBeChecked()
    await expect(goalWork).toHaveCount(0)
    await expect(scheduled).toHaveCount(0)
    await page.reload()
    await pickTrainingDay(page)
    await expect(include).not.toBeChecked()
    await expect(suggestion.getByText('Suggestions off', { exact: true })).toBeVisible()
    await expect(goalWork).toHaveCount(0)
    await expect(mainLifts).toHaveText(originalMainLifts)

    await include.click()
    await expect(include).toBeChecked()
    await expect(scheduled).toBeVisible()
    await expect(goalWork).toHaveCount(1)
    const readiness = page.getByRole('checkbox', { name: /Feeling run down today/ })
    await readiness.check()
    await expect(goalWork).toHaveCount(0)
    await expect(scheduled).toHaveCount(0)
    await expect(suggestion.getByText('Deferred today', { exact: true })).toBeVisible()
    await expect(suggestion).toContainText(/readiness is low/i)
    await readiness.uncheck()
    await expect(goalWork).toHaveCount(1)
    await expect(mainLifts).toHaveText(originalMainLifts)

    await page.getByTestId('start-plan').click()
    await expect(page).toHaveURL(/\/session\//)
    await page
      .getByRole('navigation', { name: 'Exercises in this workout' })
      .getByRole('button', { name: /^Plank\b/ })
      .click()
    await expect(page.getByRole('heading', { name: 'Plank', level: 1 })).toBeVisible()
    await expect(page.getByText(goalRationale)).toBeVisible()
    await expect(page.getByTestId('log-set')).toHaveText('Log hold')
  })

  test('shared brace loss starts a persistent focus without changing the main lifts', async ({
    page,
  }) => {
    await onboardSkipping(page)
    await seedSharedBraceLoss(page)

    const slots = page.getByTestId(/^plan-slot-\d+$/)
    const mainLifts = slots.filter({ has: page.getByText('Main lift', { exact: true }) })
    await page.goto('/train/plan')
    await pickTrainingDay(page)
    const include = page.getByRole('checkbox', { name: 'Include suggested goal work' })
    await include.click()
    await expect(include).not.toBeChecked()
    await expect(mainLifts).toHaveCount(2)
    const originalMainLifts = await mainLifts.allTextContents()

    await page.goto('/progress')
    const priorities = page.getByRole('region', { name: 'Goal training priorities' })
    await expect(priorities.getByText('Core bracing', { exact: true })).toBeVisible()
    await expect(priorities).toContainText(/bench/i)
    await expect(priorities).toContainText(/squat/i)
    await expect(priorities).toContainText(/deadlift/i)
    await expect(priorities).toContainText('1,000 lb total')
    await expect(priorities).toContainText('315 lb bench')
    const lifts = priorities.getByRole('group', { name: 'Lifts linked to this priority' })
    await lifts.getByRole('button', { name: 'Squat', exact: true }).click()
    await expect(lifts.getByRole('button', { name: 'Squat', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expect(priorities.getByText(/Squat had reported brace loss in 2 sessions/)).toBeVisible()
    await expect(priorities.getByText(/Bench press had reported brace loss/)).toHaveCount(0)
    await priorities.getByText('How APEX ranks weak spots', { exact: true }).click()
    await expect(
      priorities.getByText(/Each movement is measured against its own prior best/),
    ).toBeVisible()
    await expect(priorities.getByRole('button', { name: 'Start 4-week focus' })).toBeVisible()
    await expectNoHorizontalOverflow(page)

    await page.getByRole('link', { name: /Muscle map/ }).click()
    await expect(page.getByText('Strength vs target (recent estimated max)')).toBeVisible()
    await page.getByTestId('body-figure').locator('[data-region="abs"]').first().click()
    const region = page.getByRole('dialog', { name: 'Abs & obliques' })
    const relevance = region.getByRole('region', { name: 'Goal relevance' })
    await expect(relevance.getByText('Core bracing', { exact: true })).toBeVisible()
    await relevance.getByRole('button', { name: 'Start 4-week focus' }).click()
    await expect(relevance.getByRole('button', { name: 'Stop focus' })).toBeVisible()

    await page.goto('/progress')
    await expect(priorities.getByRole('button', { name: 'Stop focus' })).toBeVisible()
    await page.reload()
    await expect(priorities.getByRole('button', { name: 'Stop focus' })).toBeVisible()

    await priorities.getByRole('link', { name: 'Open training plan' }).click()
    await pickTrainingDay(page)
    const focused = slots.filter({ hasText: /Goal focus for/ })
    await expect(focused).toHaveCount(1)
    await expect(focused).toContainText('Plank')
    await expect(mainLifts).toHaveText(originalMainLifts)

    await page.clock.setFixedTime(new Date(Date.now() + 29 * DAY))
    await page.goto('/progress')
    await expect(priorities.getByText('Review your focus')).toBeVisible()
    await expect(priorities.getByText('Need more comparable sets')).toHaveCount(3)
    await expect(priorities.getByText(/sampled workouts with reported brace loss/)).toHaveCount(0)
    await seedSharedBraceLoss(page, [-8, -4], false)
    await page.reload()
    await expect(
      priorities.getByText('2/2 → 0/2 sampled workouts with reported brace loss'),
    ).toHaveCount(3)
    await priorities.getByRole('button', { name: 'Finish review' }).click()
    await expect(priorities.getByText('No clear bottleneck yet')).toBeVisible()
  })
})
