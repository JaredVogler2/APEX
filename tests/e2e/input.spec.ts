import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

// Stage 11: typed / spoken set entry and body-weight import (both behind flags, off by default).

async function loadDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({
    timeout: 30_000,
  })
}

async function flag(page: Page, label: string) {
  await page.goto('/settings/labs')
  const sw = page.getByRole('switch', { name: label })
  await sw.click()
  // Wait for the stored value to come back before navigating away.
  await expect(sw).toBeChecked()
}

/** Sets from the demo database for one session. */
async function setsOf(page: Page, sessionId: string) {
  return page.evaluate(async (sid) => {
    const req = indexedDB.open('apex-demo')
    const db: IDBDatabase = await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const rows = await new Promise<
      {
        sessionId: string
        reps: number
        rir: number | null
        entered: { value: number; unit: string } | null
        deletedAt: number | null
      }[]
    >((res) => {
      const r = db.transaction('sets').objectStore('sets').getAll()
      r.onsuccess = () => res(r.result as never)
    })
    db.close()
    return rows
      .filter((s) => s.sessionId === sid && s.deletedAt === null)
      .map((s) => ({ reps: s.reps, rir: s.rir, entered: s.entered }))
  }, sessionId)
}

/** A stand-in speech recognizer so the voice flow can be tested without a microphone. */
const fakeSpeech = (transcript: string | null, error?: string) => `
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() { setTimeout(() => {
      ${error ? `this.onerror && this.onerror({ error: ${JSON.stringify(error)} })` : `this.onresult && this.onresult({ results: [[{ transcript: ${JSON.stringify(transcript)} }]] })`}
      this.onend && this.onend()
    }, 30) }
    abort() {}
  }
`

test.describe('typed and spoken set entry', () => {
  test('off by default; a typed set is previewed, questioned when incomplete, and logged only on confirm', async ({
    page,
  }) => {
    await loadDemo(page)
    await page.goto('/train')
    await page.getByRole('button', { name: 'Bench', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Type or say a set' })).toHaveCount(0)
    const sessionId = page.url().split('/session/')[1]!.split(/[/?#]/)[0]!

    await flag(page, 'Type or say a set')
    await page.goto(`/session/${sessionId}`)
    await page.getByRole('button', { name: 'Type or say a set' }).click()
    const input = page.getByTestId('set-entry-input')
    await input.fill('for 5')
    await expect(page.getByTestId('set-entry-issues')).toContainText('What weight?')
    await expect(page.getByTestId('set-entry-log')).toBeDisabled()
    await input.fill('squat 315 for 3')
    await expect(page.getByTestId('set-entry-preview')).toContainText('That sounds like Back squat')
    await expect(page.getByTestId('set-entry-log')).toBeDisabled()
    expect(await setsOf(page, sessionId)).toEqual([])

    await input.fill('two twenty five for five, two left')
    const preview = page.getByTestId('set-entry-preview')
    await expect(preview).toContainText('225 lb')
    await expect(preview).toContainText('5')
    await expect(preview).toContainText('In reserve')
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
    await page.getByTestId('set-entry-log').click()
    await expect(page.getByRole('region', { name: 'Rest timer' })).toBeVisible()
    expect(await setsOf(page, sessionId)).toEqual([
      { reps: 5, rir: 2, entered: { value: 225, unit: 'lb' } },
    ])
  })

  test('voice asks first, fills the text from speech, and handles a denied microphone', async ({
    page,
  }) => {
    await page.addInitScript(fakeSpeech('bench one thirty five for eight'))
    await loadDemo(page)
    await flag(page, 'Type or say a set')
    await expect(page.getByTestId('voice-capability')).toContainText('asked before first use')
    await page.goto('/train')
    await page.getByRole('button', { name: 'Bench', exact: true }).click()
    await page.getByRole('button', { name: 'Type or say a set' }).click()
    await page.getByRole('button', { name: 'Say the set' }).click()
    await expect(page.getByText('Before using voice')).toBeVisible()
    await expect(page.getByTestId('set-entry-input')).toHaveValue('')
    // Accepting the disclosure starts listening right away (one tap).
    await page.getByRole('button', { name: 'Use voice' }).click()
    await expect(page.getByTestId('set-entry-input')).toHaveValue('bench one thirty five for eight')
    await expect(page.getByTestId('set-entry-preview')).toContainText('135 lb')
    // Nothing is logged from speech alone.
    await expect(page.getByRole('region', { name: 'Rest timer' })).toHaveCount(0)
  })

  test('a denied microphone is explained and typing still works', async ({ page }) => {
    await page.addInitScript(fakeSpeech(null, 'not-allowed'))
    await loadDemo(page)
    await flag(page, 'Type or say a set')
    await page.goto('/train')
    await page.getByRole('button', { name: 'Bench', exact: true }).click()
    await page.getByRole('button', { name: 'Type or say a set' }).click()
    await page.getByRole('button', { name: 'Say the set' }).click()
    await page.getByRole('button', { name: 'Use voice' }).click()
    await expect(page.getByText('Microphone access was denied')).toBeVisible()
    await page.getByTestId('set-entry-input').fill('185 for 5')
    await expect(page.getByTestId('set-entry-log')).toBeEnabled()
  })
})

test.describe('body-weight import', () => {
  test('CSV and Apple Health export: preview with skipped rows, then import on confirm', async ({
    page,
  }) => {
    await loadDemo(page)
    await page.goto('/progress/body')
    await expect(page.getByRole('button', { name: 'Import from a file' })).toHaveCount(0)
    await flag(page, 'Import body weight from a file')
    await page.goto('/progress/body')
    const csv =
      'Date,Weight (lb)\n2025-01-03,201.2\n2025-01-10,200.4\n03/04/2025,199\n2025-01-17,199.8\n'
    await page
      .getByTestId('body-import-file')
      .setInputFiles({ name: 'weights.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
    const preview = page.getByTestId('body-import-preview')
    await expect(preview).toContainText('3 new weigh-ins')
    await expect(preview).toContainText('Ambiguous date')
    await page.getByRole('button', { name: 'Import 3' }).click()
    await expect(page.getByText('Imported 3 weigh-ins.')).toBeVisible()
    // Re-importing the same file finds nothing new.
    await page
      .getByTestId('body-import-file')
      .setInputFiles({ name: 'weights.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
    await expect(preview).toContainText('3 already logged')
    await expect(page.getByRole('button', { name: 'Nothing new to import' })).toBeDisabled()
    await page.getByRole('button', { name: 'Cancel' }).click()
    const xml = `<?xml version="1.0"?><HealthData><Record type="HKQuantityTypeIdentifierBodyMass" unit="kg" startDate="2025-02-01 07:00:00 -0600" value="90.4"/></HealthData>`
    await page
      .getByTestId('body-import-file')
      .setInputFiles({ name: 'export.xml', mimeType: 'text/xml', buffer: Buffer.from(xml) })
    await expect(preview).toContainText('1 new weigh-in')
    await page.getByRole('button', { name: 'Import 1' }).click()
    await expect(page.getByText('Imported 1 weigh-in.')).toBeVisible()
  })
})

test.describe('screen wake lock', () => {
  test('requested only during a workout when turned on; explained when unsupported', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __wake: string[] }
      w.__wake = []
      Object.defineProperty(navigator, 'wakeLock', {
        configurable: true,
        value: {
          request: async (type: string) => {
            w.__wake.push(type)
            return { release: async () => {}, addEventListener: () => {} }
          },
        },
      })
    })
    await loadDemo(page)
    await page.goto('/settings/display')
    const sw = page.getByRole('switch', { name: 'Keep the screen on during workouts' })
    await expect(sw).toBeEnabled()
    await page.goto('/train')
    await page.getByRole('button', { name: 'Bench', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __wake: string[] }).__wake)).toEqual(
      [],
    )
    await page.goto('/settings/display')
    await sw.click()
    await expect(sw).toBeChecked()
    await page.goBack()
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __wake: string[] }).__wake))
      .toEqual(['screen'])
  })

  test('unsupported browsers see the switch disabled with a reason', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        delete (Navigator.prototype as unknown as { wakeLock?: unknown }).wakeLock
      } catch {
        /* ignore */
      }
    })
    await loadDemo(page)
    await page.goto('/settings/display')
    await expect(
      page.getByRole('switch', { name: 'Keep the screen on during workouts' }),
    ).toBeDisabled()
    await expect(page.getByText('Not available in this browser.')).toBeVisible()
  })
})
