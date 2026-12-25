import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, onboardSkipping, onboardWithLifts, seedWorkouts, stalledBench } from './helpers'

test.use({ timezoneId: 'UTC' })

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
    await expect(action(page)).toContainText('Next look: ')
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

  test('“not now” to everything says so, and what was put aside can come back', async ({ page }) => {
    await onboardWithLifts(page)
    await seedWorkouts(page, stalledBench())
    await page.goto('/progress')
    const title = action(page).getByRole('heading')
    const first = (await title.textContent())!.trim()
    const clear = answer(page).getByTestId('limiter-clear')
    // One no at a time, until there is nothing left to suggest.
    const top = answer(page).getByTestId('limiter')
    for (let n = 0; n < 15 && !(await clear.count()); n++) {
      const before = await top.allInnerTexts()
      await top.getByRole('button', { name: 'Not now' }).click()
      await expect.poll(() => top.allInnerTexts()).not.toEqual(before)
    }
    await expect(clear.getByRole('heading', { name: 'Nothing new to suggest' })).toBeVisible()
    await expect(clear).toContainText('Your bench press still isn’t going up.')
    await expectAccessible(page)
    await answer(page).getByRole('button', { name: /^Show the .*I put aside$/ }).click()
    await expect(title).toHaveText(first)
    await expect(answer(page).getByTestId('limiters-bring-back')).toHaveCount(0)
  })

  test('longer workouts are suggested once, without a day on which APEX checks them', async ({ page }) => {
    await onboardWithLifts(page)
    await seedWorkouts(page, stalledBench())
    await page.goto('/train/plan')
    await page.getByRole('button', { name: 'Change plan', exact: true }).click()
    await page.getByLabel('Minutes per session', { exact: true }).fill('30')
    await page.getByRole('button', { name: 'Save minutes' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.goto('/progress')
    await expect(action(page).getByRole('heading', { name: /^Plan \d+-minute workouts$/ })).toBeVisible()
    await expect(action(page)).not.toContainText('Next look')
    await answer(page).getByText('Your bench press has stopped improving').click()
    await expect(answer(page).getByTestId('limiter-more').getByTestId('limiter-action').getByRole('heading')).toHaveText('Make room first')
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
