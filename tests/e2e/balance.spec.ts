import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, onboardSkipping, seedWorkouts } from './helpers'

test.use({ timezoneId: 'UTC' })

/** Four workouts of one-arm rows with one side clearly weaker. */
const rows = (leftKg: number, rightKg: number) =>
  [24, 17, 10, 3].map((daysAgo) => ({
    daysAgo,
    sets: [1, 2].flatMap(() => [
      { exerciseId: 'db-row', loadKg: leftKg, reps: 8, side: 'left' as const, loadConvention: 'per-side' },
      { exerciseId: 'db-row', loadKg: rightKg, reps: 8, side: 'right' as const, loadConvention: 'per-side' },
    ]),
  }))
const evened = (page: Page) => page.locator('[data-testid^="plan-slot-"]').filter({ hasText: 'Evens out your week' })

test.describe('an even week', () => {
  test('spare minutes go to muscles the week leaves short, with the reason, and it can be turned off', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/train/plan')
    await expect(evened(page).first()).toContainText(/in the rest of your week; a typical week has at least \d+\./)
    await expect(page.getByTestId('plan-estimate')).toContainText('of 50 min')
    await expectAccessible(page)
    await page.getByRole('checkbox', { name: /^Even out my week/ }).uncheck()
    await expect(evened(page)).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('checkbox', { name: /^Even out my week/ })).not.toBeChecked()
    await expect(evened(page)).toHaveCount(0)
  })

  test('extra work can be kept every week or turned down for good', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/train/plan')
    const first = evened(page).first()
    const name = (await first.getByRole('button', { name: /^Change / }).getAttribute('aria-label'))!.replace('Change ', '')
    await first.getByRole('button', { name: /^Change / }).click()
    const sheet = page.getByRole('dialog', { name: `Change ${name}` })
    await expect(sheet).toContainText('Added to even out your week')
    await sheet.getByRole('radio', { name: 'Every week' }).click()
    await sheet.getByRole('button', { name: 'Take it out of the plan' }).click()
    await expect(evened(page).filter({ hasText: name })).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(evened(page).filter({ hasText: name })).toHaveCount(1)
  })

  test('a muscle’s sheet says what the plan gives it and offers one change', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Explore with demo data' }).click()
    await page.getByRole('button', { name: 'Load example data' }).click()
    await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({ timeout: 30_000 })
    await page.goto('/train/plan')
    await page.getByRole('checkbox', { name: /^Even out my week/ }).uncheck()
    await expect(evened(page)).toHaveCount(0)
    // Inside the app: this day has nothing extra to lose, so nothing shows when the choice is saved.
    await page.getByRole('link', { name: 'Progress', exact: true }).click()
    await page.locator('a[href="/progress/muscles"]').first().click()
    await page.getByRole('button', { name: /^Side delts/ }).click()
    const plan = page.getByTestId('region-plan')
    await expect(plan).toContainText('A normal week gives about 0 sets a week')
    const change = plan.getByTestId('suggested-change')
    await expect(change).toContainText(/Your plan gives side delts about 0 sets a week\. A typical week has at least 4\. It (adds about|takes the place of)/)
    await expect(change).toContainText('With this change')
    await expectAccessible(page)
    await change.getByRole('button', { name: 'Add to my plan' }).click()
    await expect(page.getByText('In your plan. APEX checks it again in 4 weeks.')).toBeVisible()
    await expect(plan.getByTestId('suggested-change')).toHaveCount(0)
    await page.goto('/train/plan/changes')
    await expect(page.getByTestId('plan-change')).toContainText('Dumbbell lateral raise')
  })
})

test.describe('left and right', () => {
  test('a clear gap gets one extra set for the weaker side', async ({ page }) => {
    await onboardSkipping(page)
    await seedWorkouts(page, rows(18, 30))
    await page.goto('/progress/balance')
    const sides = page.getByTestId('sides')
    await expect(sides).toContainText('One-arm dumbbell row')
    await expect(sides).toContainText('Clear gap')
    await expect(sides).toContainText(/The left side is about 40% behind, in 4 of 4 workouts since/)
    await expectAccessible(page)
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 800 })
      await expectNoHorizontalOverflow(page, `left and right at ${width}`)
    }
    const change = sides.getByTestId('suggested-change')
    await expect(change).toContainText(/on the left|extra left set/)
    await change.getByRole('button', { name: 'Not now' }).click()
    await expect(change).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await sides.getByRole('button', { name: 'Add to my plan' }).click()
    await expect(sides.getByTestId('suggested-change')).toHaveCount(0)
    await page.goto('/train/plan/changes')
    await expect(page.getByTestId('plan-change')).toContainText('One-arm dumbbell row')
  })

  test('small differences are left alone, and no data says how to get some', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/progress/balance')
    const sides = page.getByTestId('sides')
    await expect(sides).toContainText('Log a one-sided exercise')
    await seedWorkouts(page, rows(28, 30))
    await page.reload()
    await expect(sides).toContainText('No side is clearly ahead over 4 workouts.')
    await expect(sides.getByTestId('suggested-change')).toHaveCount(0)
  })
})
