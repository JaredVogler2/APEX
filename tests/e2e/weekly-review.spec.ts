import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, onboardSkipping, onboardWithLifts, seedWorkouts, stalledBench } from './helpers'

test.use({ timezoneId: 'UTC' })

const decision = (page: Page) => page.getByTestId('weekly-decision')
const card = (page: Page) => page.getByTestId('weekly-review-card')
const ready = (page: Page) => page.getByTestId('suggestion').filter({ hasText: 'Your weekly review is ready' })

/** As if the running change had been started four weeks ago, so that its check is today. */
async function startedFourWeeksAgo(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)
    const request = indexedDB.open('apex')
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('interventions', 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
      const rows = tx.objectStore('interventions').getAll()
      rows.onsuccess = () => {
        for (const r of rows.result as { status: string }[]) if (r.status === 'active') tx.objectStore('interventions').put({ ...r, startedOn: day(28), reviewOn: day(0) })
      }
    })
    db.close()
  })
}

test.describe('weekly review', () => {
  test('leads from Home to one decision, the week behind it and the weeks ahead; reading it settles it', async ({ page }) => {
    await onboardWithLifts(page)
    await seedWorkouts(page, stalledBench())
    await page.goto('/coach')
    await expect(card(page)).toContainText('New')
    await expect(card(page)).toContainText('Your bench press has stopped improving')

    await page.goto('/')
    await expect(ready(page)).toContainText('Your bench press has stopped improving')
    await ready(page).getByRole('button', { name: 'Open your review' }).click()
    await expect(page.getByRole('heading', { name: 'Weekly review', level: 1 })).toBeVisible()
    await expect(decision(page).getByRole('heading', { level: 2 })).toHaveText('Your bench press has stopped improving')
    // One change, not a list of them.
    await expect(decision(page).getByTestId('limiter-action')).toHaveCount(1)
    await expect(page.getByTestId('weekly-facts')).toContainText('Tendon work')
    await expect(page.getByTestId('weekly-checks')).toContainText('Bench press')
    await expect(page.getByTestId('weekly-checks')).toContainText(/\d+ lb now\. Expected about \d+ lb, most likely \d+ to \d+ lb\./)
    await expect(page.getByTestId('weekly-ahead')).toContainText('Next workout:')
    await expectAccessible(page)
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 800 })
      await expectNoHorizontalOverflow(page, `weekly review at ${width}`)
    }

    // Read once, it no longer asks for attention, and the finding itself is back on Home.
    await page.goto('/coach')
    await expect(card(page)).toContainText('Your bench press has stopped improving')
    await expect(card(page).getByText('New', { exact: true })).toHaveCount(0)
    await expectAccessible(page)
    await page.goto('/')
    await expect(page.getByTestId('suggestion').filter({ hasText: 'Your bench press has stopped improving' })).toBeVisible()
    await expect(ready(page)).toHaveCount(0)
  })

  test('a change that is due comes first: what the log says, then keep, go on or stop, each with Undo', async ({ page }) => {
    await onboardWithLifts(page)
    await seedWorkouts(page, stalledBench())
    await page.goto('/review')
    await decision(page).getByRole('button', { name: 'Try it' }).click()
    await expect(page.getByText(/^Started\. APEX checks it again on/)).toBeVisible()
    await startedFourWeeksAgo(page)
    await page.reload()

    await expect(decision(page).getByRole('heading', { level: 2 })).toHaveText('One of your changes is ready to check')
    const due = decision(page).getByTestId('change-review')
    await expect(due).toContainText('No change yet')
    await expect(due).toContainText('No new best yet.')
    await expectAccessible(page)
    await due.getByRole('button', { name: 'Stop it' }).click()
    await expect(page.getByText('Stopped. Your plan is as it was.')).toBeVisible()
    await expect(due).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(due).toBeVisible()

    await due.getByRole('button', { name: '4 more weeks' }).click()
    await expect(page.getByText('Another look in 4 weeks.')).toBeVisible()
    await expect(due).toHaveCount(0)
    // It goes on, so it is listed as running, with its new date.
    await expect(page.getByTestId('running-changes')).toContainText('Next look on')
  })

  test('a new athlete reads when the first one comes', async ({ page }) => {
    await onboardSkipping(page)
    await expect(ready(page)).toHaveCount(0)
    await page.goto('/coach')
    await expect(card(page)).toContainText('Your first one comes after your first week of training.')
    await card(page).click()
    await expect(page.getByText('Your first review comes after your first week', { exact: true })).toBeVisible()
    await expectAccessible(page)
  })
})
