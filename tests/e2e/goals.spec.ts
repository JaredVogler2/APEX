import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, goalRow, onboardSkipping, onboardWithLifts, seedWorkouts } from './helpers'

test.use({ timezoneId: 'UTC' })

const sheet = (page: Page) => page.getByRole('dialog')
const now = (page: Page) => page.getByTestId('goal-now')
const addGoal = async (page: Page, kind?: string) => {
  await page.getByRole('button', { name: 'Add goal' }).click()
  if (kind) await sheet(page).getByRole('radio', { name: kind }).click()
}
const save = async (page: Page) => {
  await sheet(page).getByRole('button', { name: 'Save goal' }).click()
  await expect(page.getByText('Goal saved.')).toBeVisible()
  await expect(sheet(page)).toHaveCount(0)
}
/** Eight weeks of bench press, a little heavier every week. */
const benchLog = Array.from({ length: 16 }, (_, i) => ({
  daysAgo: 57 - Math.round(i * 3.5),
  sets: Array.from({ length: 3 }, () => ({ exerciseId: 'bench-press', loadKg: 90 + i * 0.4, reps: 5, rir: 2, standard: { pause: 'paused', gear: 'raw' } })),
}))

test.describe('goals', () => {
  test('a muscle goal shows what it changes, changes the plan, and can be taken back', async ({ page }) => {
    await onboardWithLifts(page)
    await page.goto('/goals')
    await addGoal(page, 'Muscle')
    await sheet(page).getByLabel('Muscle', { exact: true }).selectOption('calves')
    const effect = sheet(page).getByTestId('goal-effect')
    await sheet(page).getByTestId('goal-sets').getByRole('textbox').fill('8')
    // From this many sets to that many (an arrow to the eye, "to" for a screen reader), and the exercise that brings them.
    await expect(effect).toContainText(/\d+(\.5)?\s*→\s*to \d+(\.5)? sets a week/)
    await expect(effect).toContainText(/calf raise.*sets? on /i)
    await expectAccessible(page)
    await save(page)
    const row = goalRow(page, 'Calves: 8 sets a week')
    await expect(row).toContainText('This week 0 of 8 sets')
    await row.click()
    // The plan now holds work for it.
    await expect(page.getByRole('heading', { name: 'In your plan' })).toBeVisible()
    await expect(page.getByRole('link', { name: /calf raise/i }).first()).toBeVisible()
    await expectAccessible(page)
    await page.getByRole('button', { name: 'Remove goal' }).click()
    await expect(row).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(row).toBeVisible()
  })

  test('a weight gets odds and dates, and a date that is out of reach moves in one tap', async ({ page }) => {
    await onboardWithLifts(page)
    await seedWorkouts(page, benchLog)
    await page.goto('/goals')
    await addGoal(page)
    await expect(sheet(page)).toContainText(/Estimated max now: \d+ lb/)
    // A target is needed, and the field says so.
    await sheet(page).getByRole('button', { name: 'Save goal' }).click()
    await expect(sheet(page).getByRole('alert')).toHaveText('Enter a target weight.')
    await expect(sheet(page).getByLabel('Target', { exact: true })).toBeFocused()
    await sheet(page).getByLabel('Target', { exact: true }).fill('275')
    await sheet(page).getByRole('button', { name: 'My own date' }).click()
    const soon = new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10)
    await sheet(page).getByLabel('Target date').fill(soon)
    await expect(sheet(page)).toContainText('Very unlikely (under 5%)')
    await save(page)
    await expect(goalRow(page, '275 lb bench')).toContainText('Behind pace')
    await goalRow(page, '275 lb bench').click()
    await expect(page.getByTestId('goal-forecast').getByRole('img')).toBeVisible()
    const move = page.getByTestId('goal-new-date')
    await expect(move).toContainText(/about as likely as not/)
    await move.getByRole('button', { name: 'Move the date' }).click()
    await expect(page.getByText(/^The date is now /)).toBeVisible()
    await expect(now(page)).toContainText('On pace')
    await expect(move).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(now(page)).toContainText('Behind pace')
  })

  test('tendon work twice a week is one tap away from Resilience', async ({ page }) => {
    await onboardWithLifts(page)
    await page.goto('/resilience')
    await page.getByRole('button', { name: 'Set a tendon goal' }).click()
    await expect(sheet(page).getByRole('radio', { name: 'Twice a week' })).toHaveAttribute('aria-checked', 'true')
    await expect(sheet(page).getByTestId('goal-effect')).toContainText(/1\s*→\s*to 2 days a week/)
    await save(page)
    const link = page.getByTestId('tendon-week').getByRole('link', { name: /^Your goal: \w+ tendons: 2 days a week/ })
    await link.click()
    await expect(now(page)).toContainText(/This week \d of 2 days/)
    await expect(page.getByRole('heading', { name: 'In your plan' })).toBeVisible()
  })

  test('only a confirmed single reaches a strength goal', async ({ page }) => {
    await onboardWithLifts(page)
    await seedWorkouts(page, benchLog)
    await page.goto('/goals')
    await addGoal(page)
    await sheet(page).getByLabel('Target', { exact: true }).fill('225')
    await expect(sheet(page)).toContainText('Your estimate is already there. A confirmed single will finish it.')
    await save(page)
    await expect(goalRow(page, '225 lb bench')).toContainText('In reach')
    await goalRow(page, '225 lb bench').click()
    await expect(page.getByRole('button', { name: 'Mark as reached' })).toHaveCount(0)
    await page.evaluate(async () => {
      const req = indexedDB.open('apex')
      const db: IDBDatabase = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error) })
      const tx = db.transaction('sets', 'readwrite')
      const all = await new Promise<Record<string, unknown>[]>((res) => { const r = tx.objectStore('sets').getAll(); r.onsuccess = () => res(r.result as Record<string, unknown>[]) })
      const last = all.sort((a, b) => Number(b.completedAt) - Number(a.completedAt))[0]!
      tx.objectStore('sets').put({ ...last, id: 'the-single', opId: 'op-the-single', setType: 'single', reps: 1, loadKg: 102.5, entered: { value: 102.5, unit: 'kg' }, rir: 0, verification: 'self-confirmed' })
      await new Promise((res) => { tx.oncomplete = res })
      db.close()
    })
    await page.reload()
    await expect(now(page)).toContainText('Reached')
    await page.getByRole('button', { name: 'Mark as reached' }).click()
    await expect(page.getByText('Goal reached. Well done.')).toBeVisible()
    await expect(goalRow(page, '225 lb bench')).toHaveCount(0)
    await expect(page.getByRole('listitem').filter({ hasText: '225 lb bench' })).toBeVisible()
    await page.getByRole('button', { name: 'Reopen' }).click()
    await expect(goalRow(page, '225 lb bench')).toBeVisible()
  })

  test('without a target weight the goal is to train every week', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Get started' }).click()
    await page.getByRole('button', { name: /General strength/ }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Skip for now' }).click()
    await page.getByRole('button', { name: 'Skip for now' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Start training' }).click()
    const row = goalRow(page, /Train \d days a week/)
    await expect(row).toContainText(/This week 0 of \d workouts/)
  })

  test('fits every phone and stays accessible, also under its old address', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/settings/goals')
    await expect(page.getByRole('heading', { name: 'Goals', level: 1 })).toBeVisible()
    await expect(goalRow(page, '1,000 lb total')).toBeVisible()
    await expectAccessible(page)
    for (const width of [320, 375, 430]) {
      await page.setViewportSize({ width, height: 740 })
      await expectNoHorizontalOverflow(page, `goals at ${width}`)
    }
    await page.setViewportSize({ width: 320, height: 640 })
    await addGoal(page)
    for (const kind of ['One lift', 'Total', 'Muscle', 'Tendons', 'Training days']) {
      await sheet(page).getByRole('radio', { name: kind }).click()
      await expectNoHorizontalOverflow(page, `${kind} at 320`)
      // Saving stays in sight whatever the kind of goal.
      await expect(sheet(page).getByRole('button', { name: 'Save goal' })).toBeInViewport({ ratio: 1 })
    }
    await expectAccessible(page)
  })
})
