import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, onboardSkipping, onboardWithLifts, seedWorkouts, type SeedSet } from './helpers'

test.use({ timezoneId: 'UTC' })

const bench: SeedSet = { exerciseId: 'bench-press', loadKg: 81, reps: 5, standard: { pause: 'paused', gear: 'raw' } }
const squat: SeedSet = { exerciseId: 'back-squat', loadKg: 122, reps: 5, standard: { depth: 'competition', gear: 'raw' } }
const deadlift: SeedSet = { exerciseId: 'deadlift', loadKg: 146, reps: 5, standard: { gear: 'raw', straps: false } }
/** The three lifts once a week for a month, in ordinary proportions, plus whatever else was trained. */
const month = (also: SeedSet[] = [], alsoOn: number[] = [23, 16, 9, 2]) =>
  [23, 16, 9, 2].flatMap((daysAgo) => [
    { daysAgo, sets: [squat, bench, ...(alsoOn.includes(daysAgo) ? also : [])] },
    { daysAgo: daysAgo + 1, sets: [deadlift] },
  ])
const lifts = (page: Page) => page.getByTestId('lift-balance')

test.describe('lift against lift', () => {
  test('a lift that was always behind is named, with one change to the plan', async ({ page }) => {
    await onboardWithLifts(page)
    await seedWorkouts(page, month([{ exerciseId: 'front-squat', loadKg: 65, reps: 5 }]))
    await page.goto('/progress')
    await page.getByRole('link', { name: /^Strength balance/ }).click()
    await expect(page.getByRole('heading', { name: 'Strength balance', level: 1 })).toBeVisible()
    const row = lifts(page).getByRole('listitem').filter({ hasText: 'Front squat' }).first()
    await expect(row).toContainText('Behind')
    await expect(row).toContainText('53% of your squat')
    await expect(row).toContainText('That usually points to the quads and holding your torso upright.')
    await expect(row).toContainText('Range from small studies. 4 workouts since')
    await expect(lifts(page).getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Bench press' }) })).toContainText('Typical')
    await expectAccessible(page)
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 800 })
      await expectNoHorizontalOverflow(page, `strength balance at ${width}`)
    }
    const change = row.getByTestId('suggested-change')
    await change.getByRole('button', { name: 'Not now' }).click()
    await expect(change).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await row.getByRole('button', { name: 'Add to my plan' }).click()
    await expect(page.getByText('In your plan. APEX checks it again in 6 weeks.')).toBeVisible()
    await expect(row).toContainText('You already decided on a change for this.')
    await page.goto('/train/plan/changes')
    await expect(page.getByTestId('plan-change')).toHaveCount(1)
    await expect(page.getByTestId('plan-change')).toContainText('Your front squat is 53% of your squat.')
  })

  test('ordinary proportions need no change, and the comparison group is one tap', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/progress/balance')
    await expect(lifts(page)).toContainText('Log your squat, bench press and deadlift')
    await seedWorkouts(page, month())
    await page.reload()
    await expect(lifts(page).getByText('Typical', { exact: true })).toHaveCount(3)
    await expect(lifts(page).getByTestId('suggested-change')).toHaveCount(0)
    // The same bench is a strong point next to other women's.
    await lifts(page).getByRole('radio', { name: 'Women' }).click()
    await expect(lifts(page).getByRole('listitem').filter({ hasText: 'Bench press' })).toContainText('Strong')
    await page.reload()
    await expect(lifts(page).getByRole('radio', { name: 'Women' })).toBeChecked()
  })
})

test.describe('a short test', () => {
  test('is offered, not added; fits the time; and its result shows on the review', async ({ page }) => {
    await onboardWithLifts(page)
    await seedWorkouts(page, month())
    await page.goto('/train/plan')
    await page.getByRole('radio', { name: '75 min' }).click()
    const offer = page.getByTestId('test-offer')
    await expect(offer).toContainText(/One set of 5 to compare with your .+\. A low result points to/)
    await expect(offer).toContainText(/About \d+ minutes/)
    await expect(page.getByText('Test set', { exact: true })).toHaveCount(0)
    await expectAccessible(page)
    const heading = (await offer.getByRole('heading').textContent())!
    const name = heading.replace(/^Test your | today$/g, '')
    // "Not now" means no test at all for a while, not the next one on the list.
    await offer.getByRole('button', { name: 'Not now' }).click()
    await expect(page.getByText('Okay. APEX won’t suggest this test again for 8 weeks.')).toBeVisible()
    await expect(offer).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(offer.getByRole('heading')).toHaveText(heading)
    await offer.getByRole('button', { name: 'Add to today' }).click()
    const slot = page.locator('[data-testid^="plan-slot-"]').filter({ hasText: 'Test set' })
    await expect(slot).toContainText(new RegExp(name, 'i'))
    await expect(slot).toContainText(/Top 1 × 5 @ \d+/)
    // At most one test at a time.
    await expect(offer).toHaveCount(0)

    await page.getByTestId('start-plan').click()
    const strip = page.getByRole('navigation', { name: 'Exercises in this workout' })
    await strip.getByRole('button', { name: new RegExp(name, 'i') }).click()
    await expect(page.getByRole('heading', { level: 1, name: new RegExp(name, 'i') })).toBeVisible()
    await expect(page.getByText('Test set', { exact: true })).toBeVisible()
    await expect(page.getByText(/^Test set, to compare with your/)).toBeVisible()
    const progress = strip.locator('[aria-current="step"]')
    const planned = Number((await progress.textContent())!.match(/0\/(\d+)$/)![1])
    for (let n = 1; n <= planned; n++) {
      await page.getByTestId('log-set').click()
      await expect(strip.getByRole('button', { name: new RegExp(`${name}.*${n}/${planned}`, 'i') })).toBeVisible()
    }
    await page.getByRole('group', { name: 'Workout controls' }).getByRole('button', { name: 'Cancel workout', exact: true }).click()
    await page.getByRole('dialog', { name: 'Cancel workout?' }).getByRole('button', { name: 'Finish and keep sets' }).click()
    await page.getByRole('button', { name: 'Out of time' }).click()
    await page.getByRole('button', { name: 'Finish and review' }).click()
    // The set was logged as planned, at the low end of the typical range.
    const result = page.getByTestId('test-result')
    await expect(result).toContainText(new RegExp(`Test result: ${name}`, 'i'))
    await expect(result).toContainText(/is \d+% of your .+\. .*(Nothing to change here|One workout is a first look)/)
    await expectAccessible(page)
    await result.getByRole('link', { name: 'See all comparisons' }).click()
    await expect(lifts(page).getByRole('listitem').filter({ hasText: new RegExp(name, 'i') })).toContainText('1 workout since')
  })
})
