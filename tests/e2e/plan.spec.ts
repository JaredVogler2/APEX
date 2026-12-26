import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow, loggedSets, onboardSkipping } from './helpers'

async function loadDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({ timeout: 30_000 })
}

test.describe('planner', () => {
  test('the time for today is the same on Home, Train and the plan, and survives a reload', async ({ page }) => {
    await onboardSkipping(page)
    const time = page.getByRole('radiogroup', { name: 'Time budget' })
    await time.getByRole('radio', { name: '40 min' }).click()
    await expect(time.getByRole('radio', { name: '40 min' })).toBeChecked()

    await page.getByRole('link', { name: 'Train', exact: true }).first().click()
    await expect(time.getByRole('radio', { name: '40 min' })).toBeChecked()
    await page.getByRole('button', { name: 'See or change the plan' }).click()
    await expect(page).toHaveURL(/\/train\/plan$/)
    await expect(time.getByRole('radio', { name: '40 min' })).toBeChecked()
    await expect(page.getByTestId('plan-estimate')).toContainText('of 40 min')
    await page.reload()
    await expect(time.getByRole('radio', { name: '40 min' })).toBeChecked()
    await time.getByRole('radio', { name: '30 min' }).click()
    await page.goBack()
    await expect(time.getByRole('radio', { name: '30 min' })).toBeChecked()
  })

  test('the usual workout length in Settings changes the weekly plan everywhere, and Undo takes it back', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/settings/profile')
    const length = page.getByRole('group', { name: 'Usual workout length' })
    await expect(length.getByRole('button', { name: '50 min' })).toHaveAttribute('aria-pressed', 'true')
    await length.getByRole('button', { name: '30 min' }).click()
    await expect(page.getByText('Workouts are 30 minutes from now on.')).toBeVisible()
    await expect(length.getByRole('button', { name: '30 min' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(length.getByRole('button', { name: '50 min' })).toHaveAttribute('aria-pressed', 'true')

    await length.getByRole('button', { name: '30 min' }).click()
    await expect(length.getByRole('button', { name: '30 min' })).toHaveAttribute('aria-pressed', 'true')
    // The way to the plan says what it has now.
    await expect(page.getByRole('group', { name: 'Days you can train per week' })).toContainText('Yours has 3 days a week.')
    await page.getByRole('link', { name: 'Change your weekly plan' }).click()
    await expect(page.getByTestId('plan-estimate')).toContainText('of 30 min')
    await page.goto('/')
    await expect(page.getByRole('radiogroup', { name: 'Time budget' }).getByRole('radio', { name: '30 min' })).toBeChecked()
    await page.goto('/coach')
    await expect(page.getByTestId('starter-intents').getByRole('button', { name: /Best use of 30 minutes/ })).toBeVisible()
  })

  test('new athlete: a weekly plan from day one, no invented loads, and versioned changes', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/train/plan')
    await expect(page.getByRole('heading', { name: 'Plan a workout', level: 1 })).toBeVisible()
    // Experience was skipped, so the plan starts simple.
    await expect(page.getByText(/Foundations \(3 days\)\s*v1/)).toBeVisible()
    await expect(page.getByTestId('week-message')).toContainText('0 of 3 workouts this week')
    await expect(page.getByText(/No recent sets to go by/).first()).toBeVisible()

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

    // Less than the main lift of the deadlift day takes alone: the plan says so and still doesn't cut rests.
    await page.getByRole('radio', { name: 'Deadlift + bench volume' }).click()
    await page.getByRole('radio', { name: '20 min' }).click()
    await expect(page.getByText(/The shortest safe version of this day takes about 2\d minutes\. Warm-ups and rests are never cut to fit\./)).toBeVisible()
    await expect(page.locator('[data-testid^="plan-slot-"]')).toHaveCount(1)
  })

  test('start a planned session; a missed top set proposes a lighter remainder, applied on tap and taken back with the set', async ({ page }) => {
    await loadDemo(page)
    await page.goto('/train/plan')
    await page.getByRole('radio', { name: '50 min' }).click()
    await page.getByTestId('start-plan').click()
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    // Log the warm-ups as planned, up to the top set.
    const current = page.getByRole('list', { name: 'Sets of Bench press' }).locator('[aria-current="step"]')
    await expect(current).toContainText('Warm-up')
    // "Last time" is the set today's weight comes from, not whatever was logged last.
    const last = page.locator('#ex-name + p')
    await expect(last).toHaveText(/^Last: \d+ lb × 3\b/)
    for (let done = 1; /Warm-up/.test(await current.innerText()); done++) {
      await page.getByTestId('log-set').click()
      await expect(loggedSets(page)).toHaveCount(done)
    }
    await expect(current).toContainText('Top set')
    // Top set: fewer reps than planned (2 of 3; a single would open the goal-verification prompt).
    const reps = page.getByTestId('reps-stepper').getByRole('textbox')
    await reps.fill('2')
    await reps.press('Enter')
    await page.getByTestId('log-set').click()
    const notice = page.getByTestId('adapt-notice')
    await expect(notice).toContainText('Missed reps on the last set')
    await expect(last).toHaveText(/^Last: \d+ lb × 5\b/)
    const next = async () => (await current.innerText()).split('\n').at(-1)!
    const planned = await next()
    const use = notice.getByRole('button', { name: /^Use [\d.]+ lb$/ })
    const lighter = (await use.innerText()).match(/[\d.]+/)![0]
    await use.click()
    await expect(page.getByText('Remaining sets lowered.')).toBeVisible()
    await expect(current).toContainText(`${lighter}×`)
    expect(planned).not.toContain(`${lighter}×`)
    await expect(notice).toHaveCount(0)
    // The set was a slip: taking it back takes the lighter weights back too, and a second try asks for the same ones.
    await page.getByRole('button', { name: 'Undo last set' }).click()
    await expect(page.getByText('Set removed. Next sets back to plan.')).toBeVisible()
    await expect(current).toContainText('Top set')
    await page.getByTestId('log-set').click()
    await expect.poll(next).toBe(planned)
    await expect(use).toHaveText(`Use ${lighter} lb`)
  })
})
