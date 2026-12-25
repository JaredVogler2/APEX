import { expect, test } from '@playwright/test'
import { loggedSets, onboardSkipping } from './helpers'

test.describe('exercise graph UI', () => {
  test.beforeEach(async ({ page }) => {
    await onboardSkipping(page)
  })

  test('search finds exercises by alias and opens details with substitutes', async ({ page }) => {
    await page.goto('/exercises')
    await page.getByRole('searchbox', { name: 'Search exercises' }).fill('rdl')
    await page.getByRole('button', { name: /^Romanian deadlift/ }).click()
    await expect(page.getByRole('heading', { name: 'Romanian deadlift', level: 1 })).toBeVisible()
    await expect(page.getByText('Upper hamstring')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Substitutes' })).toBeVisible()
    await expect(
      page.getByRole('img', { name: /Muscles worked by Romanian deadlift/ }),
    ).toBeVisible()
  })

  test('competition lift shows supporting exercises with evidence labels', async ({ page }) => {
    await page.goto('/exercises/bench-press')
    await expect(
      page.getByRole('heading', { name: 'Commonly used to support this lift' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: /Close-grip bench press/ }).first()).toBeVisible()
    await expect(page.getByText(/don't prove which muscle is limiting/)).toBeVisible()
  })

  test('favorites persist and filter', async ({ page }) => {
    await page.goto('/exercises/face-pull')
    await page.getByRole('button', { name: 'Add to favorites' }).click()
    await expect(page.getByRole('button', { name: 'Remove from favorites' })).toBeVisible()
    await page.goto('/exercises')
    await page.getByRole('button', { name: 'Favorites' }).click()
    await expect(page.getByRole('button', { name: /Face pull/ })).toBeVisible()
    await expect(page.getByText('1 exercise', { exact: true })).toBeVisible()
  })

  test('create a custom exercise and find it in search', async ({ page }) => {
    await page.goto('/exercises')
    await page.getByRole('button', { name: 'Custom' }).click()
    await page.getByLabel('Name').fill('Belt squat')
    await page.getByLabel('Movement').selectOption('squat')
    await page.getByLabel('Load convention').selectOption('plate-loaded')
    await page.getByRole('button', { name: 'Quads', exact: true }).first().click()
    await page.getByRole('button', { name: 'Save exercise' }).click()
    await expect(page.getByRole('heading', { name: 'Belt squat', level: 1 })).toBeVisible()
    await expect(page.getByText('Loads are tracked per machine')).toBeVisible()
    await page.goto('/exercises')
    await page.getByRole('searchbox', { name: 'Search exercises' }).fill('belt')
    await expect(page.getByRole('button', { name: /Belt squat/ })).toBeVisible()
  })

  test('an own exercise carries a workout through a reload, and keeps its name after being deleted', async ({ page }) => {
    await page.goto('/exercises')
    await page.getByRole('button', { name: 'Custom' }).click()
    await page.getByLabel('Name').fill('Belt squat')
    await page.getByLabel('Movement').selectOption('squat')
    await page.getByLabel('Load convention').selectOption('total')
    await page.getByRole('button', { name: 'Quads', exact: true }).first().click()
    // Half steps, also with a comma; what can't be read is asked for at its field.
    const step = page.getByLabel(/^Smallest step/)
    await step.fill('lots')
    await page.getByRole('button', { name: 'Save exercise' }).click()
    await expect(step).toBeFocused()
    await step.fill('2,5')
    await page.getByRole('button', { name: 'Save exercise' }).click()
    await expect(page.getByRole('heading', { name: 'Belt squat', level: 1 })).toBeVisible()

    await page.goto('/train')
    await page.getByRole('button', { name: /^Quick session/ }).click()
    await page.getByRole('button', { name: 'Add exercise' }).click()
    await page.getByRole('searchbox', { name: 'Search exercises' }).fill('belt')
    await page.getByRole('button', { name: /^Belt squat/ }).first().click()
    await expect(page.getByRole('heading', { name: 'Belt squat', level: 1 })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Belt squat', level: 1 })).toBeVisible()
    const weight = page.getByTestId('load-stepper').getByRole('textbox')
    await weight.fill('100')
    await weight.press('Enter')
    await page.getByRole('button', { name: 'Increase Weight' }).click()
    await expect(weight).toHaveValue('102.5')
    const reps = page.getByTestId('reps-stepper').getByRole('textbox')
    await reps.fill('6')
    await reps.press('Enter')
    await page.getByTestId('log-set').click()
    await expect(loggedSets(page)).toHaveCount(1)
    const workout = page.url()

    await page.goto('/exercises')
    await page.getByRole('searchbox', { name: 'Search exercises' }).fill('belt')
    await page.getByRole('button', { name: /Belt squat/ }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByRole('button', { name: 'Delete exercise' }).click()
    await expect(page.getByText('Exercise deleted.')).toBeVisible()
    await page.goto('/exercises')
    await page.getByRole('searchbox', { name: 'Search exercises' }).fill('belt')
    await expect(page.getByRole('button', { name: /^Hip/ }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: /^Belt squat/ })).toHaveCount(0)
    await page.goto(workout)
    await expect(page.getByRole('heading', { name: 'Belt squat', level: 1 })).toBeVisible()
    await expect(loggedSets(page)).toHaveAccessibleName(/102\.5 lb × 6/)
  })

  test('a weight stack with half steps is stored as typed', async ({ page }) => {
    await page.goto('/settings/equipment')
    await page.getByLabel('Equipment type').selectOption('cable')
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    const form = page.getByRole('dialog', { name: 'New cable' })
    await form.getByLabel('Name').fill('Cable by the window')
    await form.getByLabel(/^Lightest/).fill('7.5')
    await form.getByLabel(/^Heaviest/).fill('97,5')
    await form.getByLabel(/^Step/).fill('')
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(form.getByRole('alert')).toBeVisible()
    await form.getByLabel(/^Step/).fill('7.5')
    await form.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(form).toBeHidden()
    await expect(page.getByText(/7\.5–97\.5 lb/)).toBeVisible()
    await page.getByRole('button', { name: /^Cable by the window/ }).click()
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(page.getByRole('button', { name: /^Cable by the window/ })).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(page.getByRole('button', { name: /^Cable by the window/ })).toBeVisible()
  })

  test('equipment availability changes substitutions', async ({ page }) => {
    await page.goto('/settings/equipment')
    await expect(page.getByText('Barbell (45 lb)', { exact: true })).toBeVisible()
    const sw = page.getByRole('switch', { name: /Barbell \(45 lb\) available/ })
    await sw.click()
    // Wait for the write to commit (live query re-renders) before a full navigation.
    await expect(sw).toHaveAttribute('aria-checked', 'false')
    await page.goto('/exercises/back-squat')
    await expect(page.getByText('Not in your equipment list')).toBeVisible()
  })

  test('edit plates with validation', async ({ page }) => {
    await page.goto('/settings/equipment')
    await page.getByRole('button', { name: /^Plates/ }).click()
    await page.getByLabel('Plates (weight x pairs)').fill('45x4, oops')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText(/use "weight x pairs"/)).toBeVisible()
    await page.getByLabel('Plates (weight x pairs)').fill('45x4, 25x2, 10x2, 5x2, 2.5x2, 1.25x2')
    await page.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByText(/1\.25×4 lb/)).toBeVisible()
  })
})
