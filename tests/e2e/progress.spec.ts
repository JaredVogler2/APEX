import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { goalRow, onboardSkipping } from './helpers'

async function demo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({
    timeout: 30_000,
  })
}

test.describe('analytics and progress', () => {
  test('new athlete sees honest empty states, never invented numbers', async ({ page }) => {
    await onboardSkipping(page)
    await expect(goalRow(page, '315 lb bench')).toContainText('No estimated max yet for bench')
    await expect(goalRow(page, '315 lb bench')).toContainText('Needs a first set')
    await page.goto('/progress')
    await expect(page.getByText('No training logged yet')).toBeVisible()
    await expect(page.getByTestId('holding-back').getByRole('heading', { name: 'Too early to say' })).toBeVisible()
    await page.goto('/coach')
    await expect(page.getByText('Log your first workout')).toBeVisible()
  })

  test('demo: confirmed single and estimate are shown separately; chart has a table fallback', async ({
    page,
  }) => {
    await demo(page)
    // On the goal: what was lifted, and what the sets suggest, each with its own name.
    await goalRow(page, '315 lb bench').click()
    await expect(page.getByTestId('goal-now')).toContainText(/Estimated max now\s*[\d,.]+ lb/)
    await expect(page.getByTestId('goal-now')).toContainText(/Confirmed [\d,.]+ lb/)
    await expect(page.getByTestId('goal-forecast')).toContainText('It’s a forecast, not a promise.')
    await page.goto('/progress/lift/bench')
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    await expect(page.getByText('Estimated max', { exact: true })).toBeVisible()
    await expect(page.getByText('Actual singles', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: /View .*rep record workout/ }).first()).toBeVisible()
    await page.getByRole('button', { name: 'Show as table' }).click()
    await expect(page.getByRole('columnheader', { name: 'Est. max (lb)' })).toBeVisible()
    // The lift leads to the goals it counts toward, with the same odds as everywhere else.
    await expect(page.getByRole('list', { name: 'Goals for this lift' }).getByTestId('goal-row')).toHaveCount(2)
    const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
    expect(
      scan.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => v.id),
    ).toEqual([])
  })

  test('demo: goals separate rolling total, same-day total and estimate', async ({ page }) => {
    await demo(page)
    await page.goto('/progress')
    const overview = page.getByRole('region', { name: 'Week to date' })
    await expect(overview.getByText('Effort recorded')).toBeVisible()
    await expect(overview.getByRole('link', { name: 'Workout history' })).toHaveAttribute('href', '/train/history')
    await expect(page.getByRole('img', { name: /^Logged hard sets by week/ })).toBeVisible()
    await goalRow(page, '1,000 lb total').click()
    await expect(page.getByText(/Rolling best total/)).toBeVisible()
    await expect(page.getByText(/Best same-day total/)).toBeVisible()
    await expect(page.getByText(/^Estimated total: .*never counted as reached/)).toBeVisible()
    await expect(page.getByText(/Planning targets to reach the total/)).toBeVisible()
  })

  test('log body weight, see the trend, delete with undo', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/progress/body')
    const input = page.getByTestId('body-stepper').getByRole('textbox')
    for (const v of ['201.4', '200.8', '200.2']) {
      await input.fill(v)
      await input.press('Enter')
      await page.getByRole('button', { name: 'Save weigh-in' }).click()
      await expect(page.getByText('Body weight saved.')).toBeVisible()
    }
    await expect(page.getByText('Trend', { exact: true })).toBeVisible()
    await page
      .getByRole('button', { name: /Delete weigh-in/ })
      .first()
      .click()
    await expect(page.getByText('Weigh-in deleted.')).toBeVisible()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByRole('button', { name: /Delete weigh-in/ })).toHaveCount(3)
  })

  test('desktop uses a sidebar instead of the tab bar', async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop layout only')
    await onboardSkipping(page)
    await expect(
      page
        .getByRole('navigation', { name: 'Main' })
        .getByRole('link', { name: 'Exercise library' }),
    ).toBeVisible()
    await expect(page.getByText('APEX — by')).toBeVisible()
  })
})
