import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, onboardSkipping, onboardWithLifts, seedWorkouts } from './helpers'

test.use({ timezoneId: 'UTC' })

const strip = (page: Page) => page.getByRole('navigation', { name: 'Exercises in this workout' })

async function startPlanned(page: Page) {
  await page.goto('/train/plan')
  await page.getByTestId('start-plan').click()
  await expect(strip(page)).toBeVisible()
}

/** Exercises still to do, by the name on their button. */
const planned = (page: Page) => strip(page).locator('button:not(.line-through)').filter({ hasText: /\d+\/\d+/ }).allInnerTexts()

test.describe('time in a workout', () => {
  test('less time: shows what goes first, one tap does it, and everything can come back', async ({ page }) => {
    await onboardWithLifts(page)
    await startPlanned(page)
    await page.getByTestId('log-set').click()
    await expect(page.getByText(/^Set 2 of/)).toBeVisible()
    const before = await planned(page)

    await page.getByRole('button', { name: /Change the time/ }).click()
    const sheet = page.getByRole('dialog', { name: 'How much longer do you have?' })
    await expect(sheet.getByRole('button', { name: 'Pick your time' })).toBeDisabled()
    await sheet.getByRole('button', { name: '20 min', exact: true }).click()
    await expect(sheet.getByTestId('time-preview')).toContainText(/Leaves out|Fewer sets/)
    await expectAccessible(page)
    await expectNoHorizontalOverflow(page, 'time view')
    await sheet.getByRole('button', { name: 'Plan the last 20 minutes' }).click()
    await expect(page.getByText('The rest now fits your time.')).toBeVisible()
    await expect(sheet).toHaveCount(0)
    await expect.poll(async () => (await planned(page)).length).toBeLessThan(before.length)
    const short = await planned(page)
    // The main lift is still first, with the set that was done.
    expect(short[0]).toMatch(/^Bench press/)
    expect(short[0]).toContain('1/')

    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect.poll(() => planned(page)).toEqual(before)

    // The menu leads to the same place, and more time brings everything back.
    await page.getByRole('button', { name: 'Workout menu' }).click()
    await page.getByRole('button', { name: /More or less time/ }).click()
    await sheet.getByRole('button', { name: '15 min', exact: true }).click()
    await sheet.getByRole('button', { name: 'Plan the last 15 minutes' }).click()
    await expect.poll(async () => (await planned(page)).length).toBeLessThan(before.length)
    await page.reload()
    await expect(strip(page)).toBeVisible()
    expect((await planned(page)).length).toBeLessThan(before.length)
    await page.getByRole('button', { name: /Change the time/ }).click()
    await sheet.getByRole('button', { name: /Bring everything back/ }).click()
    await expect(page.getByText('Everything is back in.')).toBeVisible()
    await expect.poll(() => planned(page)).toEqual(before)
  })

  test('running late: APEX offers to trim, and keeping everything is as easy', async ({ page }) => {
    await onboardWithLifts(page)
    await page.clock.install()
    await startPlanned(page)
    const before = await planned(page)
    await expect(page.getByTestId('time-notice')).toHaveCount(0)
    await page.clock.fastForward('25:00')
    const notice = page.getByTestId('time-notice')
    await expect(notice).toContainText(/About \d+ min over 50/)
    await expect(notice).toContainText(/Trimming (leaves out|means fewer sets)/)
    await expect(page.getByRole('button', { name: /Change the time/ })).toContainText(/\d+ over/)
    await expectAccessible(page)

    await notice.getByRole('button', { name: 'Keep everything' }).click()
    await expect(page.getByText(/Planned for \d+ minutes now\./)).toBeVisible()
    await expect(notice).toHaveCount(0)
    expect(await planned(page)).toEqual(before)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()

    await notice.getByRole('button', { name: 'Trim to fit' }).click()
    await expect(page.getByText('The rest now fits your time.')).toBeVisible()
    await expect(notice).toHaveCount(0)
    expect((await planned(page)).length).toBeLessThan(before.length)
    await expectNoHorizontalOverflow(page, 'after trimming')
  })

  test('estimates follow the athlete’s own pace, and that can be switched off', async ({ page }) => {
    await onboardWithLifts(page)
    // Four workouts with six minutes from set to set: much slower than the model expects.
    const lift = (exerciseId: string, loadKg: number) => Array.from({ length: 5 }, () => ({ exerciseId, loadKg, reps: 5, rir: 2 }))
    await seedWorkouts(page, [2, 4, 7, 9].map((daysAgo) => ({ daysAgo, sets: [...lift('bench-press', 90), ...lift('back-squat', 120)], every: 6, minutes: 62 })))
    await page.goto('/train/plan')
    const real = page.getByRole('checkbox', { name: /Plan with my real pace/ })
    await expect(real).toBeChecked()
    await expect(page.getByText(/Your last 4 workouts took about \d+% longer than APEX’s estimate\./)).toBeVisible()
    await expect(page.getByText(/your pace \+\d+/)).toBeVisible()
    const slots = page.getByTestId(/^plan-slot-/)
    const slow = await slots.count()
    await real.uncheck()
    await expect(page.getByText(/your pace \+\d+/)).toHaveCount(0)
    await expect.poll(() => slots.count()).toBeGreaterThan(slow)
    await page.reload()
    await expect(real).not.toBeChecked()
  })
})

test.describe('weekly tendon work', () => {
  test('one exercise per lift, in the plan by itself, and it can be done on its own', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/resilience')
    const card = page.getByTestId('tendon-week')
    for (const lift of ['bench', 'squat', 'deadlift']) await expect(card.getByTestId(`tendon-${lift}`)).toBeVisible()
    await expect(card.getByTestId('tendon-squat')).toContainText('Up next')
    await expectAccessible(page)
    await expectNoHorizontalOverflow(page, 'tendon week')
    await card.getByRole('button', { name: 'Do it now instead' }).click()
    await expect(strip(page)).toBeVisible()
    expect(await planned(page)).toHaveLength(3)
    await expect(page.getByText(/Weekly tendon work for your bench\./)).toBeVisible()
  })

  test('swap it, turn it off for good, and turn it back on', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/train/plan')
    const slot = page.getByTestId(/^plan-slot-/).filter({ hasText: 'Weekly tendon work' })
    await expect(slot).toHaveCount(1)
    await expect(slot).toContainText('Leg extension isometric hold')
    await slot.getByRole('button', { name: /^Change/ }).click()
    const sheet = page.getByRole('dialog', { name: /^Change Leg extension/ })
    await expect(sheet).toContainText('Weekly tendon work for your squat')
    // Every swap on offer loads the same tendons.
    await expect(sheet.getByText(/^Loads your (patellar|quadriceps)/).first()).toBeVisible()
    await expectAccessible(page)
    await sheet.getByRole('radio', { name: 'Every week' }).click()
    await sheet.getByRole('button', { name: /Spanish squat hold/ }).click()
    await expect(slot).toContainText('Spanish squat hold')
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(slot).toContainText('Leg extension isometric hold')

    await slot.getByRole('button', { name: /^Change/ }).click()
    await sheet.getByRole('radio', { name: 'Every week' }).click()
    await sheet.getByRole('button', { name: 'Take it out of the plan' }).click()
    await expect(page.getByText(/No weekly tendon work for your squat\./)).toBeVisible()
    await expect(page.getByTestId(/^plan-slot-/).filter({ hasText: 'Leg extension isometric hold' })).toHaveCount(0)
    await page.goto('/resilience')
    const row = page.getByTestId('tendon-squat')
    await expect(row).toContainText('You turned it off.')
    await row.getByRole('button', { name: 'Turn on tendon work for your squat' }).click()
    await expect(row).toContainText('Up next')
  })
})
