import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Page, type Request } from '@playwright/test'
import { offlineReady } from './helpers'

// Stage 12 release gates: creator attribution, a full-tour network capture and service-worker
// cache inspection. Runs against the production build with production headers.

const CREATOR = 'jaredvogler.com'

async function loadDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({
    timeout: 30_000,
  })
}

test.describe('release gates', () => {
  test('creator attribution is exact, local and linked only on purpose', async ({
    page,
    context,
    isMobile,
  }) => {
    const external: string[] = []
    page.on('request', (r) => {
      if (new URL(r.url()).hostname.endsWith(CREATOR)) external.push(r.url())
    })
    await page.goto('/')
    // Welcome / onboarding signature.
    await expect(page.getByText(CREATOR, { exact: true }).first()).toBeVisible()
    const manifest = (await (await page.request.get('/manifest.webmanifest')).json()) as {
      name: string
      icons: { src: string }[]
    }
    expect(manifest.name).toBe(`APEX — by ${CREATOR}`)
    for (const i of manifest.icons)
      expect(i.src.startsWith('/') || !i.src.includes('://')).toBe(true)
    await expect(page.locator('meta[name="author"]')).toHaveAttribute('content', CREATOR)

    await loadDemo(page)
    for (const path of ['/settings', '/settings/about']) {
      await page.goto(path)
      const link = page.getByRole('link', { name: CREATOR }).first()
      await expect(link).toBeVisible()
      await expect(link).toHaveAttribute('href', `https://${CREATOR}`)
      await expect(link).toHaveAttribute('target', '_blank')
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    }
    if (!isMobile) {
      await page.goto('/progress')
      await expect(page.getByRole('contentinfo').getByRole('link', { name: CREATOR })).toBeVisible()
    }
    // Nothing contacted the creator site until the athlete chooses to open it.
    expect(external).toEqual([])
    await context.route(`https://${CREATOR}/**`, (r) => r.fulfill({ status: 200, body: 'ok' }))
    await page.goto('/settings/about')
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('link', { name: CREATOR }).first().click(),
    ])
    expect(new URL(popup.url()).hostname).toBe(CREATOR)
  })

  test('full tour: only same-origin GETs, no bodies, no third parties, no AI calls', async ({
    page,
  }) => {
    test.setTimeout(150_000)
    const seen: Request[] = []
    page.on('request', (r) => seen.push(r))
    await loadDemo(page)
    const origin = new URL(page.url()).origin
    // Turn on optional features so they are toured too.
    await page.goto('/settings/labs')
    for (const name of ['Strength lab', 'Type or say a set', 'Import body weight from a file']) {
      const sw = page.getByRole('switch', { name })
      await sw.click()
      await expect(sw).toBeChecked()
    }
    const tour = [
      '/',
      '/train',
      '/train/plan',
      '/train/history',
      '/progress',
      '/progress/lift/bench',
      '/progress/plateau',
      '/progress/body',
      '/resilience',
      '/exercises',
      '/exercises/bench-press',
      '/coach',
      '/lab',
      '/settings',
      '/settings/profile',
      '/settings/goals',
      '/goals',
      '/settings/equipment',
      '/settings/restrictions',
      '/settings/display',
      '/settings/ai',
      '/settings/labs',
      '/settings/data',
      '/settings/privacy',
      '/settings/about',
    ]
    for (const path of tour) {
      await page.goto(path)
      await page.waitForLoadState('networkidle')
    }
    // A workout: log a set, ask the on-device coach in place.
    await page.goto('/train')
    await page.getByRole('button', { name: 'Bench', exact: true }).click()
    await page.getByTestId('log-set').click()
    await expect(page.getByRole('region', { name: 'Rest timer' })).toBeVisible()
    await page.getByRole('button', { name: 'Ask APEX', exact: true }).click()
    await page
      .getByRole('dialog', { name: 'Ask APEX' })
      .getByTestId('ask-intents')
      .getByRole('button')
      .first()
      .click()
    await expect(page.getByTestId('coach-answer')).toBeVisible()

    const offenders = seen.filter(
      (r) => new URL(r.url()).origin !== origin || r.method() !== 'GET' || r.postData(),
    )
    expect(offenders.map((r) => `${r.method()} ${r.url()}`)).toEqual([])
    // Requests carry no training content in URLs (no query strings beyond the app's own routes).
    for (const r of seen) expect(new URL(r.url()).search, r.url()).toBe('')
  })

  test('service worker caches only static app files — never training data or API responses', async ({
    page,
  }) => {
    await loadDemo(page)
    await page.goto('/train')
    await page.getByRole('button', { name: 'Bench', exact: true }).click()
    await page.getByTestId('log-set').click()
    await expect(page.getByRole('region', { name: 'Rest timer' })).toBeVisible()
    await offlineReady(page)
    const report = await page.evaluate(async () => {
      const out: { url: string; type: string | null; hasTraining: boolean }[] = []
      const logs: { type: string | null; digest: string }[] = []
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        for (const req of await cache.keys()) {
          const res = await cache.match(req)
          const type = res?.headers.get('content-type') ?? null
          // Only the shipped blank log belongs here. A text search cannot inspect a PDF.
          if (res && req.url === location.origin + '/apex-workout.pdf') {
            const hash = await crypto.subtle.digest('SHA-256', await res.arrayBuffer())
            const digest = Array.from(new Uint8Array(hash), (b) =>
              b.toString(16).padStart(2, '0'),
            ).join('')
            logs.push({ type, digest })
            continue
          }
          // Scripts are immutable build output (checked by path below); other text responses
          // (HTML, JSON, manifest) must not contain athlete data.
          const script = !!type && /javascript/.test(type)
          const text = type && !script && /text|json/.test(type) ? await res!.clone().text() : ''
          out.push({
            url: req.url,
            type,
            hasTraining: /"reps":\s*\d|"valueKg"|"loadKg"|"sessionId"/.test(text),
          })
        }
      }
      return { origin: location.origin, entries: out, logs }
    })
    const digest = createHash('sha256')
      .update(readFileSync('public/apex-workout.pdf'))
      .digest('hex')
    expect(report.logs).toEqual([{ type: 'application/pdf', digest }])
    expect(report.entries.length).toBeGreaterThan(0)
    for (const e of report.entries) {
      expect(new URL(e.url).origin, e.url).toBe(report.origin)
      expect(new URL(e.url).pathname, e.url).toMatch(
        /^\/($|index\.html$|assets\/|icons\/|manifest\.webmanifest$|favicon|apple-touch|brand\/|robots)/,
      )
      if (e.type && /javascript/.test(e.type))
        expect(new URL(e.url).pathname, e.url).toMatch(/^\/assets\/[\w.-]+-[\w-]{6,}\.js$/)
      expect(e.hasTraining, e.url).toBe(false)
    }
  })
})
