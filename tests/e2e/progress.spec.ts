import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { onboardSkipping } from './helpers'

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
    await expect(page.getByText('Log bench press sets to see an estimated max.')).toBeVisible()
    await page.goto('/progress')
    await expect(page.getByText('No training logged yet')).toBeVisible()
    await expect(page.getByTestId('holding-back').getByRole('heading', { name: 'Too early to say' })).toBeVisible()
    await page.goto('/coach')
    await expect(page.getByText('Log your first session')).toBeVisible()
  })

  test('demo: confirmed single and estimate are shown separately; chart has a table fallback', async ({
    page,
  }) => {
    await demo(page)
    await expect(page.getByText('Best confirmed single')).toBeVisible()
    await expect(page.getByText(/^Estimated max [\d,.]+ lb \(vertical marker\)$/)).toBeVisible()
    await page.goto('/progress/lift/bench')
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    await expect(page.getByText('Estimated max (from sets)', { exact: true })).toBeVisible()
    await expect(page.getByText('Actual singles', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: /View .*rep record workout/ }).first()).toBeVisible()
    await page.getByRole('button', { name: 'Show as table' }).click()
    await expect(page.getByRole('columnheader', { name: 'Est. max (lb)' })).toBeVisible()
    await expect(
      page.getByText(
        /scenario, not a prediction|projection needs|too far to project|No upward trend/,
      ),
    ).toBeVisible()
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
    await expect(page.getByText(/Rolling best total/)).toBeVisible()
    await expect(page.getByText(/Best same-day total/)).toBeVisible()
    await expect(page.getByText(/never counted as an achievement/)).toBeVisible()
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
