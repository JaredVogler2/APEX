import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, onboardSkipping, onboardWithLifts, seedWorkouts, type SeedWorkout } from './helpers'

test.use({ timezoneId: 'UTC' })

/** Twelve weeks, two workouts each: the bench press stays at 100 kg while squat and deadlift go up. */
const stalledBench = (): SeedWorkout[] =>
  Array.from({ length: 24 }, (_, i) => {
    const week = Math.floor(i / 2)
    const main =
      i % 2 === 0
        ? { exerciseId: 'back-squat', loadKg: 120 + 2 * week, reps: 5, rir: 2, standard: { depth: 'competition', gear: 'raw' } }
        : { exerciseId: 'deadlift', loadKg: 150 + 2.5 * week, reps: 5, rir: 2, standard: { gear: 'raw', straps: false } }
    const bench = { exerciseId: 'bench-press', loadKg: 100, reps: 5, rir: 2, standard: { pause: 'paused', gear: 'raw' } }
    return { daysAgo: Math.round((23 - i) * 3.5) + 1, title: 'Upper and lower', sets: [bench, bench, bench, main, main, main] }
  })
const answer = (page: Page) => page.getByTestId('holding-back')
const action = (page: Page) => answer(page).getByTestId('limiter-action').first()

test.describe('what’s holding you back', () => {
  test('one finding with its cause and one change: put aside, undo, accept, take back', async ({ page }) => {
    await onboardWithLifts(page)
    await seedWorkouts(page, stalledBench())
    await page.goto('/progress')
    const top = answer(page).getByTestId('limiter')
    await expect(top.getByRole('heading', { level: 3 })).toContainText('bench press')
    await expect(top).toContainText('Most likely cause')
    await top.getByText('Why this comes first').click()
    await expect(top).toContainText('A lift that stopped needs a change more than one that is still going up.')
    await answer(page).getByText('How APEX decides what comes first').click()
    await expect(answer(page).getByText('Nothing in your plan changes until you say yes.', { exact: false })).toBeVisible()
    await expectAccessible(page)
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 800 })
      await expectNoHorizontalOverflow(page, `progress at ${width}`)
    }

    const title = action(page).getByRole('heading')
    const first = (await title.textContent())!.trim()
    await action(page).getByRole('button', { name: 'Not now' }).click()
    await expect(page.getByText('Okay. APEX looks for something else.')).toBeVisible()
    await expect(title).not.toHaveText(first)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(title).toHaveText(first)

    await action(page).getByRole('button', { name: 'Try it' }).click()
    await expect(page.getByText(/^Started\. APEX checks it again on/)).toBeVisible()
    await expect(answer(page).getByTestId('running-changes')).toContainText('Next look on')
    // The change is running, so the lift is no longer an open question.
    await expect(answer(page).getByRole('heading', { name: first })).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(answer(page).getByTestId('running-changes')).toHaveCount(0)
    await expect(title).toHaveText(first)
  })

  test('a new athlete is told what to log, and pain always comes first', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/progress')
    await expect(answer(page).getByRole('heading', { name: 'Too early to say' })).toBeVisible()
    await expect(answer(page).getByTestId('limiter-action')).toHaveCount(0)

    await seedWorkouts(page, stalledBench())
    await page.goto('/progress')
    await expect(answer(page).getByTestId('limiter')).toContainText('bench press')
    await page.goto('/resilience')
    await page.getByRole('button', { name: 'Check in' }).first().click()
    await page.getByLabel('Area', { exact: true }).selectOption('elbow')
    await page.getByLabel('A sudden pop or snap').check()
    await page.getByRole('button', { name: 'Save check-in' }).click()
    await page.getByRole('button', { name: 'Understood' }).click()
    await page.goto('/progress')
    const top = answer(page).getByTestId('limiter')
    await expect(top).toContainText(/elbow/i)
    await top.getByText('Why this comes first').click()
    await expect(top).toContainText('It always comes first.')
    // Pain is settled with a check-in, never put aside or answered with a training change.
    await expect(top.getByRole('button', { name: 'Not now' })).toHaveCount(0)
    await expect(top.getByRole('button', { name: 'Try it' })).toHaveCount(0)
    await expectAccessible(page)
  })
})
