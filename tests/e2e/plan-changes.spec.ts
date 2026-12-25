import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

const noViolations = async (page: Page) => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
}
/** The planned exercise itself, not a mention of it in another one's explanation. */
const slot = (page: Page, name: string) => page.locator('[data-testid^="plan-slot-"]').filter({ has: page.getByText(name, { exact: true }) })

test.describe('changing the plan', () => {
  test('swap for today: survives a reload, leaves the weekly plan alone, and can be undone', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/train/plan')
    await page.getByRole('button', { name: 'Change Chest-supported dumbbell row' }).click()
    const sheet = page.getByRole('dialog', { name: /^Change Chest-supported/ })
    await expect(sheet.getByRole('radio', { name: 'Just today' })).toBeChecked()
    await noViolations(page)
    await sheet.getByRole('button', { name: /^Seated cable row/ }).click()
    await expect(slot(page, 'Seated cable row')).toContainText('Changed for today')
    await expect(slot(page, 'Chest-supported dumbbell row')).toHaveCount(0)
    await page.reload()
    await expect(slot(page, 'Seated cable row')).toContainText('Changed for today')
    // The week keeps its own version: the change belongs to today only.
    await page.goto('/train/plan/changes')
    await expect(page.getByText('No changes', { exact: true })).toBeVisible()
    await page.goBack()
    await page.getByRole('button', { name: 'Undo today’s changes' }).click()
    await expect(slot(page, 'Chest-supported dumbbell row')).toHaveCount(1)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(slot(page, 'Seated cable row')).toHaveCount(1)
  })

  test('today’s change can become permanent, and every change is listed and can be stopped', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/train/plan')
    // Leave one out for today, then make a swap part of every week.
    await page.getByRole('button', { name: 'Change Plank' }).click()
    await page.getByRole('button', { name: 'Leave it out today' }).click()
    await expect(slot(page, 'Plank')).toHaveCount(0)
    await page.getByRole('button', { name: 'Change Chest-supported dumbbell row' }).click()
    await page.getByRole('radio', { name: 'Every week' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Barbell row/ }).click()
    await expect(slot(page, 'Barbell row')).toContainText('Your change')

    await page.getByRole('button', { name: 'Add an exercise' }).click()
    await page.getByLabel('Search exercises').fill('lateral raise')
    // The plan already gives lateral raises today to even out the week, so only "every week" makes sense.
    await page.getByRole('dialog').getByRole('button', { name: /Dumbbell lateral raise/ }).first().click()
    await expect(page.getByRole('dialog')).toContainText('Already in today’s workout.')
    await expect(page.getByRole('dialog')).toContainText(/Goes on .+ and .+\./)
    await page.getByRole('button', { name: 'Add every week' }).click()

    await page.getByRole('link', { name: '2 changes to this plan' }).click()
    const changes = page.getByTestId('plan-change')
    await expect(changes).toHaveCount(2)
    await expect(changes.filter({ hasText: 'Barbell row instead of Chest-supported dumbbell row' })).toContainText('You · since')
    await noViolations(page)
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 800 })
      await expectNoHorizontalOverflow(page, `plan changes at ${width}`)
    }
    await page.getByRole('button', { name: /^Stop: Barbell row/ }).click()
    await expect(changes).toHaveCount(1)
    await page.goto('/train/plan')
    await expect(slot(page, 'Chest-supported dumbbell row')).toHaveCount(1)
  })

  test('sets for today are used exactly, and the workout starts with them', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/train/plan')
    await page.getByRole('button', { name: 'Change Bench press' }).click()
    const sheet = page.getByRole('dialog')
    // A typed number counts with the first tap on Save, which is also what leaves the field.
    await sheet.getByRole('textbox', { name: 'Work sets' }).fill('4')
    await sheet.getByRole('button', { name: 'Save' }).click()
    await expect(slot(page, 'Bench press')).toContainText('4 × 5')
    await page.setViewportSize({ width: 320, height: 640 })
    await expectNoHorizontalOverflow(page, 'plan with a change at 320')
    await page.getByTestId('start-plan').click()
    await expect(page).toHaveURL(/\/session\//)
    // Used up: the next plan starts from the weekly plan again.
    await page.goto('/train/plan')
    await expect(slot(page, 'Bench press')).toContainText('3 × 5')
  })

  test('an exercise can be ruled out for good and allowed again', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/train/plan')
    await page.getByRole('button', { name: 'Change Plank' }).click()
    await page.getByRole('button', { name: 'Never plan this exercise' }).click()
    await expect(slot(page, 'Plank')).toHaveCount(0)
    await expect(page.getByText('takes the place of Plank')).toBeVisible()
    await page.goto('/exercises/plank')
    await expect(page.getByText('APEX never plans this')).toBeVisible()
    await page.goto('/train/plan/changes')
    await page.getByRole('button', { name: 'Allow' }).click()
    await expect(page.getByText('Plank can be planned again.')).toBeVisible()
    await page.goto('/train/plan')
    await expect(slot(page, 'Plank')).toHaveCount(1)
  })
})
