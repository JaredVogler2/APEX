import { expect, test } from '@playwright/test'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

test.describe('image placeholders', () => {
  test('exercise detail shows a labelled demonstration placeholder that a final image can replace', async ({
    page,
  }) => {
    await onboardSkipping(page)
    await page.goto('/exercises/bench-press')
    const slot = page.locator('[data-asset-slot="exercise-bench-press"]')
    await expect(slot).toBeVisible()
    await expect(slot).toHaveAttribute('data-asset-placeholder', '')
    await expect(slot).toHaveAttribute('role', 'img')
    await expect(slot).toHaveAttribute('aria-label', 'Bench press demonstration (placeholder)')
    await expect(slot).toContainText('Image placeholder')
    await expectNoHorizontalOverflow(page, 'exercise detail with placeholder')
  })

  test('the welcome illustration slot appears only on tall screens', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 915 })
    await page.goto('/')
    await expect(page.locator('[data-asset-slot="onboarding-hero"]')).toBeVisible()
    for (const height of [844, 667]) {
      await page.setViewportSize({ width: 390, height })
      await expect(page.locator('[data-asset-slot="onboarding-hero"]')).toBeHidden()
      await expect(page.getByRole('button', { name: 'Get started' })).toBeInViewport()
    }
  })
})
