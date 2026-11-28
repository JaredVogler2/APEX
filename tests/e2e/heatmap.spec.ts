import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

async function loadDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({ timeout: 30_000 })
}

/** WCAG relative-luminance contrast between two CSS colours (hex or rgb()). */
async function contrastOf(page: Page, a: string, b: string): Promise<number> {
  return page.evaluate(
    ([va, vb]) => {
      const toRgb = (css: string): [number, number, number] => {
        const el = document.createElement('div')
        el.style.color = css
        document.body.appendChild(el)
        const m = getComputedStyle(el).color.match(/[\d.]+/g)!.map(Number)
        el.remove()
        return [m[0]!, m[1]!, m[2]!]
      }
      const lum = ([r, g, bl]: [number, number, number]) => {
        const f = (c: number) => {
          const s = c / 255
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
        }
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl)
      }
      const cs = getComputedStyle(document.documentElement)
      const la = lum(toRgb(cs.getPropertyValue(va).trim()))
      const lb = lum(toRgb(cs.getPropertyValue(vb).trim()))
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
    },
    [a, b] as const,
  )
}

test.describe('body heat map', () => {
  test('new athlete: tendon focus by default, muscle balance asks for more data', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/resilience')
    const panel = page.getByRole('region', { name: 'Body heat map' })
    await expect(panel.getByRole('radio', { name: 'Tendon focus' })).toHaveAttribute('aria-checked', 'true')
    await expect(panel.getByTestId('focus-legend')).toBeVisible()
    await expect(panel.getByText('No logged sets in the last 7 days yet.')).toBeVisible()
    await panel.getByRole('radio', { name: 'Muscle balance' }).click()
    await expect(panel.getByText('Log two or more weeks of training to see muscle balance.')).toBeVisible()
    await expect(panel.getByTestId('body-figure').locator('[data-region="chest"]').first()).toHaveAttribute('data-tone', 'none')
  })

  test('male / female figure: defaults from the profile category, remembered on this device', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/resilience')
    const panel = page.getByRole('region', { name: 'Body heat map' })
    await expect(panel.getByRole('radio', { name: 'Male', exact: true })).toHaveAttribute('aria-checked', 'true')
    await expect(panel.getByTestId('body-figure').locator('path[fill="var(--body-hair)"]')).toHaveCount(0)
    await panel.getByRole('radio', { name: 'Female', exact: true }).click()
    await expect(panel.getByRole('radio', { name: 'Female', exact: true })).toHaveAttribute('aria-checked', 'true')
    await expect(panel.getByTestId('body-figure').locator('path[fill="var(--body-hair)"]')).toHaveCount(2)
    await page.reload()
    await expect(page.getByRole('region', { name: 'Body heat map' }).getByRole('radio', { name: 'Female', exact: true })).toHaveAttribute('aria-checked', 'true')
    await expectNoHorizontalOverflow(page, '/resilience figure toggle')
  })

  test('with training history: strength heat map, red/yellow/green balance, weakest areas, tap for reasons', async ({ page }) => {
    await loadDemo(page)
    await page.goto('/progress')
    const panel = page.getByRole('region', { name: 'Body heat map' })
    const figure = panel.getByTestId('body-figure')
    // Progress opens on the strength heat map.
    await expect(panel.getByRole('radio', { name: 'Strength heat map' })).toHaveAttribute('aria-checked', 'true')
    await expect(panel.getByRole('heading', { name: 'Where your training lands' })).toBeVisible()
    await expect(panel.getByTestId('heat-legend')).toBeVisible()
    await expect(panel.getByTestId('most-trained')).toContainText('sets/week')
    expect(await figure.locator('[data-tone="heat"]').count()).toBeGreaterThan(0)

    await panel.getByRole('radio', { name: 'Muscle balance' }).click()
    await expect(panel.getByRole('heading', { name: /^\d-week muscle balance$/ })).toBeVisible()
    const tones = await figure.locator('[data-region]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tone')))
    expect(tones.some((t) => t === 'green' || t === 'yellow' || t === 'red')).toBe(true)
    expect(tones.every((t) => ['green', 'yellow', 'red', 'none'].includes(t ?? ''))).toBe(true)
    await expect(panel.getByTestId('balance-legend')).toContainText('Weak spot')

    // Weakest areas with cropped thumbnails; tapping one shows why.
    const weakest = panel.getByTestId('weakest-areas')
    await expect(weakest.getByRole('button')).not.toHaveCount(0)
    await expect(weakest.getByTestId('body-thumb').first()).toBeVisible()
    await weakest.getByRole('button').first().click()
    await expect(panel.getByText(/ · (Weak spot|Check)$/).first()).toBeVisible()

    // Tapping a muscle on the figure shows why it has its colour.
    await figure.locator('[data-region="chest"]').first().click()
    await expect(panel.getByText(/^Chest · /)).toBeVisible()
    // The full list is the accessible equivalent.
    await panel.getByText('All muscles').click()
    const row = panel.getByRole('list', { name: 'Muscle balance by region' }).getByRole('button', { name: /Quads/ })
    await row.click()
    await expect(row).toHaveAttribute('aria-expanded', 'true')
    await expect(panel.getByText('Strength vs target (recent estimated max)')).toBeVisible()
    await expectNoHorizontalOverflow(page, '/progress heat map')
  })

  test('the figure contrasts with its panel and the page in light and dark themes', async ({ page }) => {
    await onboardSkipping(page)
    for (const theme of ['light', 'dark'] as const) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme)
      // Non-text contrast (WCAG 1.4.11): the silhouette outline must stand out at ≥ 3:1.
      expect(await contrastOf(page, '--body-outline', '--body-panel'), `${theme}: outline vs panel`).toBeGreaterThanOrEqual(3)
      expect(await contrastOf(page, '--body-outline', '--bg'), `${theme}: outline vs page`).toBeGreaterThanOrEqual(3)
      expect(await contrastOf(page, '--body-outline', '--body-base'), `${theme}: outline vs body`).toBeGreaterThanOrEqual(3)
      // Red / green regions stay distinguishable from the bare body colour.
      expect(await contrastOf(page, '--heat-red', '--body-base'), `${theme}: red vs body`).toBeGreaterThanOrEqual(1.8)
      expect(await contrastOf(page, '--heat-green', '--body-base'), `${theme}: green vs body`).toBeGreaterThanOrEqual(1.8)
    }
  })

  test('heat map has no axe violations in either mode', async ({ page }) => {
    await loadDemo(page)
    await page.goto('/resilience')
    const panel = page.getByRole('region', { name: 'Body heat map' })
    await expect(panel).toBeVisible()
    let results = await new AxeBuilder({ page }).include('[aria-label="Body heat map"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
    await panel.getByRole('radio', { name: 'Muscle balance' }).click()
    results = await new AxeBuilder({ page }).include('[aria-label="Body heat map"]').withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })
})
