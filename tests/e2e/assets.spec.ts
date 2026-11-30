import { expect, test } from '@playwright/test'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

test.describe('local artwork', () => {
  test('exercise details show loaded movement illustrations and the shared anatomy', async ({
    page,
  }) => {
    await onboardSkipping(page)
    for (const id of [
      'back-squat',
      'bench-press',
      'deadlift',
      'spanish-squat',
      'goblet-squat',
      'face-pull',
    ]) {
      await page.goto(`/exercises/${id}`)
      const slot = page.locator(`img[data-asset-slot="exercise-${id}"]`)
      await slot.scrollIntoViewIfNeeded()
      await expect(slot).toBeVisible()
      await expect
        .poll(() => slot.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0)
      await expect(page.getByRole('heading', { name: 'How to' })).toBeVisible()
      await expect(page.getByTestId('body-figure').locator('image')).toHaveAttribute(
        'href',
        /\.webp$/,
      )
    }
    await expectNoHorizontalOverflow(page, 'exercise detail with artwork')

    await page.goto('/exercises/spanish-squat')
    await expect(
      page.getByTestId('body-figure').locator('[data-region="quads"]').first(),
    ).toHaveAttribute('fill', '#267eea')
    await expect(
      page.getByTestId('body-figure').locator('[data-region="glutes"]').first(),
    ).toHaveAttribute('fill', '#a8bbec')

    await page.goto('/progress/muscles')
    await page.getByRole('radio', { name: 'Female' }).click()
    await expect(page.getByTestId('body-figure')).toHaveAttribute('data-figure', 'female')
    await page.goto('/exercises/back-squat')
    await expect(page.getByTestId('body-figure')).toHaveAttribute('data-figure', 'female')

    await page.goto('/exercises/plank')
    const alignment = page.getByRole('button', { name: 'Body alignment' })
    await alignment.click()
    await expect(alignment).toHaveAttribute('aria-pressed', 'true')
    const figure = page.getByRole('img', { name: /Plank with a line connecting/ })
    await expect
      .poll(() => figure.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
    await alignment.click()
    await expect(page.getByRole('img', { name: 'Movement illustration for Plank' })).toBeVisible()
  })

  test('competition and support lifts show two loaded positions', async ({ page }) => {
    await onboardSkipping(page)
    for (const [id, initial, alternate] of [
      ['back-squat', 'At depth', 'Standing setup'],
      ['bench-press', 'Lockout', 'Chest touch'],
      ['deadlift', 'Floor setup', 'Lockout'],
      ['hip-thrust', 'Hips extended', 'Lowered position'],
      ['pallof-press', 'Arms extended', 'Handle at chest'],
    ] as const) {
      await page.goto(`/exercises/${id}`)
      const positions = page.getByRole('group', { name: 'Movement positions' })
      const first = positions.getByRole('button', { name: initial, exact: true })
      const second = positions.getByRole('button', { name: alternate, exact: true })
      const artwork = page.locator(`img[data-asset-slot="exercise-${id}"]`)
      await expect(first).toHaveAttribute('aria-pressed', 'true')
      await expect.poll(() => artwork.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
      const initialSrc = await artwork.getAttribute('src')
      await second.click()
      await expect(second).toHaveAttribute('aria-pressed', 'true')
      await expect(artwork).not.toHaveAttribute('src', initialSrc!)
      await expect(artwork).toHaveAttribute('alt', new RegExp(alternate))
      await expect.poll(() => artwork.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
    }
    await expectNoHorizontalOverflow(page, 'lift position selector')
  })

  test('movement guide works from a plan and an offline active set', async ({ page, context }) => {
    await onboardSkipping(page)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.goto('/train/plan')
    await page.getByRole('button', { name: 'How to do Bench press', exact: true }).click()
    const guide = page.getByRole('dialog', { name: 'How to · Bench press' })
    await expect(guide.getByRole('img')).toBeVisible()
    await guide.getByRole('button', { name: 'Close' }).click()
    await expect(guide).toBeHidden()
    await expect(page.getByTestId('start-plan')).toBeEnabled()

    await page.setViewportSize({ width: 390, height: 640 })
    await page.goto('/train')
    await page.getByRole('button', { name: 'Bench', exact: true }).click()
    const load = page.getByTestId('load-stepper').getByRole('textbox')
    await load.fill('135')
    await load.press('Enter')
    await page.getByRole('button', { name: 'Pause workout', exact: true }).click()
    await expect(page.getByText('Workout paused', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Resume workout', exact: true }).click()
    await expect(page.getByText('Workout paused', { exact: true })).toBeHidden()
    const session = page.url()
    await context.setOffline(true)
    await page
      .locator('header')
      .getByRole('button', { name: 'How to do Bench press', exact: true })
      .click()
    await expect
      .poll(() => guide.getByRole('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
    await guide.getByRole('button', { name: 'Close' }).click()
    await expect(page).toHaveURL(session)
    await expect(load).toHaveValue('135')
    await expectNoHorizontalOverflow(page, 'active workout with movement guide')
  })

  test('welcome artwork and entry choices fit on iPhone-sized screens', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/')
    const photo = page.getByRole('img', { name: 'Strength athlete gripping a loaded barbell' })
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
    await expect(page.getByRole('link', { name: 'jaredvogler.com' })).toHaveAttribute(
      'href',
      'https://jaredvogler.com',
    )

    for (const viewport of [
      { width: 390, height: 844 },
      { width: 375, height: 667 },
      { width: 320, height: 568 },
    ]) {
      await page.setViewportSize(viewport)
      await expect(photo).toBeInViewport({ ratio: 0.98 })
      for (const name of ['Get started', 'Explore with demo data', 'Restore from a backup']) {
        await expect(page.getByRole('button', { name })).toBeInViewport({ ratio: 1 })
      }
      await expectNoHorizontalOverflow(page, `welcome at ${viewport.width} px`)
    }
  })

  test('welcome entrance respects system and app motion preferences', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.goto('/')
    const photo = page.getByRole('img', { name: 'Strength athlete gripping a loaded barbell' })
    await expect(photo).not.toHaveCSS('animation-name', 'none')
    await page.evaluate(() => (document.documentElement.dataset['motion'] = 'reduce'))
    await expect(photo).toHaveCSS('animation-name', 'none')
    await page.evaluate(() => delete document.documentElement.dataset['motion'])
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect(photo).toHaveCSS('animation-name', 'none')
    await expect(page.getByRole('button', { name: 'Get started' })).toBeEnabled()
  })
})
