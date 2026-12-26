import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow, goalRow, offlineReady, onboardSkipping, onboardWithLifts } from './helpers'

test.describe('foundation', () => {
  test('first launch → onboarding (all skipped) → home survives reload', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: /Get stronger/ })).toBeVisible()
    await onboardSkipping(page)
    await expect(goalRow(page, '1,000 lb total')).toBeVisible()
    await expect(goalRow(page, '315 lb bench')).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()
    await expect(goalRow(page, '315 lb bench')).toBeVisible()
  })

  test('onboarding with a known lift stores it as a self-reported baseline', async ({ page }) => {
    await onboardWithLifts(page)
    const baselines = await page.evaluate(async () => {
      const req = indexedDB.open('apex')
      const db: IDBDatabase = await new Promise((res, rej) => {
        req.onsuccess = () => res(req.result)
        req.onerror = () => rej(req.error)
      })
      return new Promise<unknown[]>((res) => {
        const r = db.transaction('baselines').objectStore('baselines').getAll()
        r.onsuccess = () => res(r.result)
      })
    })
    expect(baselines).toHaveLength(1)
    expect(baselines[0]).toMatchObject({
      source: 'baseline',
      reps: 5,
      entered: { value: 245, unit: 'lb' },
    })
  })

  test('onboarding works offline after the first load', async ({ page, context }) => {
    await page.goto('/')
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    // Reload once so the page is controlled by the installed worker.
    await page.reload()
    await offlineReady(page)
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: /Get stronger/ })).toBeVisible()
    await onboardSkipping(page)
    await expect(page.getByText('Offline · Workouts and on-device coaching available')).toBeVisible()
    // Deep link navigation offline is served by the app shell.
    await page.goto('/settings/display')
    await expect(page.getByRole('heading', { name: 'Display & timer' })).toBeVisible()
    await context.setOffline(false)
  })

  test('export → delete all → restore round-trip through the UI', async ({ page }) => {
    await onboardWithLifts(page)
    await page.goto('/settings/data')
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export all data (JSON)' }).click()
    const download = await downloadPromise
    const path = await download.path()
    expect(download.suggestedFilename()).toMatch(/^apex-export-\d{4}-\d{2}-\d{2}\.json$/)

    await page.getByRole('button', { name: 'Delete all data' }).click()
    await page.getByLabel('Type "DELETE" to confirm').fill('DELETE')
    await page.getByRole('button', { name: 'Delete everything' }).click()
    await expect(page.getByRole('heading', { name: /Get stronger/ })).toBeVisible()

    await page.getByRole('button', { name: 'Restore from a backup' }).click()
    await page.getByTestId('import-file').setInputFiles(path!)
    await expect(page.getByTestId('import-preview')).toBeVisible()
    await page.getByRole('button', { name: 'Import', exact: true }).click()
    await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()
    await expect(goalRow(page, '315 lb bench')).toBeVisible()
  })

  test('moves an encrypted backup into a fresh browser and retries a mistyped passphrase', async ({
    page, browser, baseURL,
  }) => {
    await onboardWithLifts(page)
    await page.goto('/settings/data')
    await page.getByRole('button', { name: 'Encrypted backup (recommended)' }).click()
    await page.getByLabel('Passphrase', { exact: true }).fill('test-only training file')
    await page.getByLabel('Repeat passphrase').fill('test-only training file')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Create backup' }).click()
    const path = await (await download).path()

    const destination = await browser.newContext({ baseURL })
    try {
      const fresh = await destination.newPage()
      await fresh.goto('/')
      await fresh.getByRole('button', { name: 'Restore from a backup' }).click()
      await expect(fresh.getByRole('heading', { name: 'Restore your training' })).toBeVisible()
      await fresh.getByTestId('import-file').setInputFiles(path!)
      await fresh.getByLabel('Backup passphrase').fill('mistyped passphrase')
      await fresh.getByRole('button', { name: 'Decrypt and preview' }).click()
      await expect(fresh.getByRole('alert')).toContainText('Could not decrypt')
      await fresh.getByLabel('Backup passphrase').fill('test-only training file')
      await fresh.getByRole('button', { name: 'Decrypt and preview' }).click()
      await expect(fresh.getByTestId('import-preview')).toContainText('Baseline lifts')
      await fresh.getByRole('button', { name: 'Import', exact: true }).click()
      await expect(fresh.getByRole('heading', { name: "Today's training" })).toBeVisible()
      await fresh.reload()
      await expect(goalRow(fresh, '315 lb bench')).toBeVisible()
    } finally {
      await destination.close()
    }
  })

  test('settings shows offline readiness and full backup recency', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/settings')
    await expect(page.getByText('Ready for offline use')).toBeVisible()
    await page.getByRole('button', { name: /Data & backup.*No full backup yet/ }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export all data (JSON)' }).click()
    await download
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await expect(page.getByRole('button', { name: /Data & backup.*Last full export today/ })).toBeVisible()
  })

  test('a page that loaded past the offline copy is taken back in and works without signal', async ({ page, context }) => {
    await onboardSkipping(page)
    await page.reload()
    await offlineReady(page)
    // A forced reload skips the offline copy, like a page that loads just as the copy becomes ready.
    const devtools = await context.newCDPSession(page)
    await devtools.send('Page.reload', { ignoreCache: true })
    await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()
    await offlineReady(page)
    await context.setOffline(true)
    await page.getByRole('link', { name: 'Progress', exact: true }).filter({ visible: true }).click()
    await expect(page.getByRole('heading', { name: 'Progress', level: 1 })).toBeVisible()
    await context.setOffline(false)
  })

  test('settings reports when the browser blocks offline storage', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'serviceWorker', {
        get() { throw new DOMException('Storage blocked', 'SecurityError') },
      })
    })
    await onboardSkipping(page)
    await page.goto('/settings')
    await expect(page.getByText('Offline storage unavailable in this browser')).toBeVisible()
  })

  test('a corrupted import is rejected and changes nothing', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/settings/data')
    await page.getByTestId('import-file').setInputFiles({
      name: 'bad.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"format":"apex-export","__proto__":{"polluted":true}}'),
    })
    await expect(page.getByRole('alert').filter({ hasText: 'Import rejected' })).toBeVisible()
    expect(await page.evaluate(() => (({}) as Record<string, unknown>)['polluted'])).toBeUndefined()
  })

  test('settings changes propagate across tabs', async ({ page, context }) => {
    await onboardSkipping(page)
    const other = await context.newPage()
    await other.goto('/')
    await expect(other.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()
    await page.goto('/settings/display')
    await page.getByRole('radio', { name: 'Dark' }).click()
    await expect
      .poll(() => other.evaluate(() => document.documentElement.dataset['theme']))
      .toBe('dark')
    await page.getByRole('radio', { name: 'Light' }).click()
    await expect
      .poll(() => other.evaluate(() => document.documentElement.dataset['theme']))
      .toBe('light')
  })

  test('demo mode is isolated from real data', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Explore with demo data' }).click()
    await page.getByRole('button', { name: 'Load example data' }).click()
    await expect(page.getByText('Demo data — not your records')).toBeVisible({ timeout: 30_000 })
    const realProfiles = await page.evaluate(async () => {
      const names = (await indexedDB.databases()).map((d) => d.name)
      return names
    })
    expect(realProfiles).toContain('apex-demo')
    await page.getByRole('button', { name: 'Exit' }).click()
    await expect(page.getByRole('heading', { name: /Get stronger/ })).toBeVisible()
  })

  const LAYOUT_PATHS = [
    '/',
    '/settings',
    '/settings/data',
    '/settings/profile',
    '/settings/goals',
    '/goals',
    '/settings/display',
    '/settings/equipment',
    '/exercises',
    '/exercises/bench-press',
    '/exercises/copenhagen-plank',
  ]

  for (const width of [320, 375, 430]) {
    test(`no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')
      await expectNoHorizontalOverflow(page)
      await onboardSkipping(page)
      for (const path of LAYOUT_PATHS) {
        await page.goto(path)
        await page.waitForLoadState('networkidle')
        await expectNoHorizontalOverflow(page, path)
      }
    })
  }

  test.describe('with a wide fallback font', () => {
    // CI runners render system-ui with wider fonts (e.g. DejaVu Sans) than many desktops; layouts
    // must not depend on narrow glyphs. bypassCSP is needed only to inject the test stylesheet.
    test.use({ bypassCSP: true })
    test('no horizontal overflow at 320px', async ({ page }) => {
      const wide =
        "*, *::before, *::after { font-family: 'DejaVu Sans', 'Verdana', sans-serif !important; }"
      await page.setViewportSize({ width: 320, height: 800 })
      await page.goto('/')
      await page.addStyleTag({ content: wide })
      await expectNoHorizontalOverflow(page, 'welcome')
      await onboardSkipping(page)
      for (const path of LAYOUT_PATHS) {
        await page.goto(path)
        await page.addStyleTag({ content: wide })
        await page.waitForLoadState('networkidle')
        await expectNoHorizontalOverflow(page, path)
      }
    })
  })

  test('accessibility: welcome, home and settings have no serious axe violations', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { name: /Get stronger/ })).toBeVisible()
    const scan = async () => {
      const r = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        .analyze()
      return r.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map(
          (v) =>
            `${v.id}: ${v.nodes
              .map((n) => n.target.join(' '))
              .slice(0, 3)
              .join(', ')}`,
        )
    }
    expect(await scan()).toEqual([])
    await onboardSkipping(page)
    expect(await scan()).toEqual([])
    for (const path of ['/settings', '/settings/data', '/settings/profile']) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
      expect(await scan(), path).toEqual([])
    }
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/')
    expect(await scan(), 'dark home').toEqual([])
  })

  test('production CSP blocks inline script and unknown origins', async ({ page }) => {
    const res = await page.goto('/')
    const csp = res?.headers()['content-security-policy'] ?? ''
    expect(csp).toContain("script-src 'self'")
    expect(csp).toContain("frame-ancestors 'none'")
    const blocked = await page.evaluate(async () => {
      try {
        await fetch('https://example.com/collect', { method: 'POST', body: 'x' })
        return false
      } catch {
        return true
      }
    })
    expect(blocked).toBe(true)
  })
})

test('changing setup units converts entries and preserves a dated baseline', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Body weight (lb)').fill('200')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Weight (lb)').nth(1).fill('100')
  await page.getByLabel('Reps', { exact: true }).nth(1).fill('5')
  await page.getByLabel('Date of bench press set').fill('2025-05-01')
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('radio', { name: 'Kilograms (kg)' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByLabel('Body weight (kg)')).toHaveValue('90.718')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByLabel('Weight (kg)').nth(1)).toHaveValue('45.359')
  await expect(page.getByLabel('Date of bench press set')).toHaveValue('2025-05-01')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Start training' }).click()
  await expect(page.getByRole('heading', { name: "Today's training" })).toBeVisible()
  const baseline = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open('apex')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const all = db.transaction('baselines').objectStore('baselines').getAll()
      all.onsuccess = () => { db.close(); resolve(all.result[0]) }
      all.onerror = () => reject(all.error)
    }
  }))
  expect(baseline).toMatchObject({ performedOn: '2025-05-01', loadKg: 45.359 })
})
