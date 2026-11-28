import { expect, test } from '@playwright/test'
import { onboardSkipping } from './helpers'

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
