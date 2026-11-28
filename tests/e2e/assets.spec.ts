import { expect, test } from '@playwright/test'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

test.describe('local artwork', () => {
  test('main lifts have loaded images and other exercises retain text cues', async ({ page }) => {
    await onboardSkipping(page)
    for (const id of ['back-squat', 'bench-press', 'deadlift']) {
      await page.goto(`/exercises/${id}`)
      const slot = page.locator(`img[data-asset-slot="exercise-${id}"]`)
      await slot.scrollIntoViewIfNeeded()
      await expect(slot).toBeVisible()
      await expect.poll(() => slot.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    }
    await expectNoHorizontalOverflow(page, 'exercise detail with artwork')

    await page.goto('/exercises/goblet-squat')
    await expect(page.getByRole('heading', { name: 'How to' })).toBeVisible()
    await expect(page.locator('[data-asset-slot="exercise-goblet-squat"]')).toHaveCount(0)
  })

  test('welcome artwork fits on iPhone-sized screens with the primary action', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    await expect(page.getByRole('img', { name: 'Strength athlete gripping a loaded barbell' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Get started' })).toBeInViewport()

    await page.setViewportSize({ width: 375, height: 667 })
    await expect(page.getByRole('img', { name: 'Strength athlete gripping a loaded barbell' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Get started' })).toBeInViewport()
  })
})
