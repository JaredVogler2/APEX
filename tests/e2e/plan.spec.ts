import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

async function loadDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({ timeout: 30_000 })
}

test.describe('planner', () => {
  test('the time selected in Train carries into the plan and survives reload', async ({ page }) => {
    await onboardSkipping(page)
    await page.getByRole('button', { name: 'Start workout', exact: true }).click()
    await page.getByRole('group', { name: 'Time available' }).getByRole('button', { name: '40 min' }).click()
    await page.getByRole('button', { name: "Plan today's session" }).click()

    const time = page.getByRole('radiogroup', { name: 'Time budget' })
    await expect(page).toHaveURL(/\/train\/plan$/)
    await expect(time.getByRole('radio', { name: '40 min' })).toBeChecked()
    await expect(page.getByTestId('plan-estimate')).toContainText('of 40 min')
    await page.reload()
    await expect(time.getByRole('radio', { name: '40 min' })).toBeChecked()
    // The choice is for today's workout, wherever it is shown.
    await page.goBack()
    await expect(page.getByRole('group', { name: 'Time available' }).getByRole('button', { name: '40 min' })).toHaveAttribute('aria-pressed', 'true')
    await page.goForward()
    await time.getByRole('radio', { name: '30 min' }).click()
    await page.goBack()
    await expect(page.getByRole('group', { name: 'Time available' }).getByRole('button', { name: '30 min' })).toHaveAttribute('aria-pressed', 'true')
  })

  test('new athlete: a weekly plan from day one, no invented loads, and versioned changes', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/train/plan')
    await expect(page.getByRole('heading', { name: 'Plan a session', level: 1 })).toBeVisible()
    // Experience was skipped, so the plan starts simple.
    await expect(page.getByText(/Foundations \(3 days\)\s*v1/)).toBeVisible()
    await expect(page.getByTestId('week-message')).toContainText('0 of 3 sessions this week')
    await expect(page.getByText(/No history on this lift yet/).first()).toBeVisible()

    await page.getByRole('button', { name: 'Change plan', exact: true }).click()
    await expect(page.getByRole('radio', { name: /Foundations \(3 days\)/ })).toContainText('Suggested for you')
    await page.getByRole('radio', { name: /APEX 1,000 \(4 days\)/ }).click()
    await expect(page.getByText(/v1 · Foundations \(3 days\) · active/)).toBeVisible()
    await page.getByRole('button', { name: 'Save as new version' }).click()
    await expect(page.getByText(/previous version is kept in history/)).toBeVisible()
    await expect(page.getByText(/APEX 1,000 \(4 days\)\s*v2/)).toBeVisible()
    await expectNoHorizontalOverflow(page, '/train/plan')
  })

  test('onboarding shows the weekly plan, explains a beginner limit and lets the athlete pick', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Get started' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await page.getByRole('button', { name: '6', exact: true }).click()
    await page.getByLabel('Body weight (lb)').fill('180')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Skip for now' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    const plan = page.getByRole('region', { name: 'Your weekly plan' })
    await expect(plan.getByRole('heading', { name: 'Foundations (4 days)' })).toBeVisible()
    await expect(plan).toContainText('You chose 6 days')
    await expect(plan.getByRole('listitem')).toHaveCount(4)
    await plan.getByText('Choose a different plan').click()
    await plan.getByRole('radio', { name: /Foundations \(2 days\)/ }).click()
    await expect(plan.getByRole('heading', { name: 'Foundations (2 days)' })).toBeVisible()
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
    await expectNoHorizontalOverflow(page, 'onboarding ready step')
    await page.getByRole('button', { name: 'Start training' }).click()
    await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()
    await page.goto('/train/plan')
    await expect(page.getByText(/Foundations \(2 days\)\s*v1/)).toBeVisible()
  })

  test('time budgets: shorter sessions trim optional work and say what was left out', async ({ page }) => {
    await loadDemo(page)
    await page.goto('/train/plan')
    await page.getByRole('radio', { name: '75 min' }).click()
    const long = await page.locator('[data-testid^="plan-slot-"]').count()
    await page.getByRole('radio', { name: '30 min' }).click()
    await expect(page.getByText('Left out to fit 30 min')).toBeVisible()
    const short = await page.locator('[data-testid^="plan-slot-"]').count()
    expect(short).toBeLessThan(long)
    const est = await page.getByTestId('plan-estimate').textContent()
    const [used, budget] = (est ?? '').match(/\d+/g)!.map(Number)
    expect(used!).toBeLessThanOrEqual(budget!)
    // Loads come from the athlete's own history (demo), shown in lb.
    await expect(page.getByTestId('plan-slot-0')).toContainText(/@ \d+ lb/)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])

    // Less than the main lift alone takes at this athlete's pace: the plan says so and still doesn't cut rests.
    await page.getByRole('radio', { name: '20 min' }).click()
    await expect(page.getByText(/The shortest safe version of this day takes about 2\d minutes\. Warm-ups and rests are never cut to fit\./)).toBeVisible()
    await expect(page.locator('[data-testid^="plan-slot-"]')).toHaveCount(1)
  })

  test('start a planned session; a missed top set proposes a lighter remainder (applied only on tap)', async ({ page }) => {
    await loadDemo(page)
    await page.goto('/train/plan')
    await page.getByRole('radio', { name: '50 min' }).click()
    await page.getByTestId('start-plan').click()
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    // Log the warm-ups as planned.
    for (let i = 0; i < 8; i++) {
      if ((await page.getByRole('button', { name: /^Top/ }).count()) > 0 || (await page.getByText(/^Top set/).count()) > 0) break
      const label = await page.getByTestId('log-set').textContent()
      const setType = await page.getByRole('button', { name: /Warm-up|Top|Working|Back-off/ }).first().textContent()
      if (!/Warm-up/.test(setType ?? '')) break
      await page.getByTestId('log-set').click()
      await expect(page.getByTestId('log-set')).not.toHaveText(label ?? '')
    }
    // Top set: fewer reps than planned (2 of 3; a single would open the goal-verification prompt).
    const reps = page.getByTestId('reps-stepper').getByRole('textbox')
    await reps.fill('2')
    await reps.press('Enter')
    await page.getByTestId('log-set').click()
    const notice = page.getByTestId('adapt-notice')
    await expect(notice).toContainText('Missed reps on the last set')
    await notice.getByRole('button', { name: 'Apply −5%' }).click()
    await expect(page.getByText('Remaining sets lowered.')).toBeVisible()
  })
})
