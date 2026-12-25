import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

async function symptomsInDb(page: Page): Promise<{ region: string; pain: number; phase: string }[]> {
  return page.evaluate(async () => {
    const req = indexedDB.open('apex')
    const db: IDBDatabase = await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const rows = await new Promise<{ region: string; pain: number; phase: string }[]>((res) => {
      const r = db.transaction('symptoms').objectStore('symptoms').getAll()
      r.onsuccess = () => res(r.result as { region: string; pain: number; phase: string }[])
    })
    db.close()
    return rows
  })
}

async function startLift(page: Page, label: 'Bench' | 'Squat' | 'Deadlift', heading: string) {
  await page.goto('/train')
  await page.getByRole('button', { name: label, exact: true }).click()
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible()
}

test.describe('resilience', () => {
  test('a red-flag check-in pauses affected exercises everywhere', async ({ page }) => {
    await onboardSkipping(page)
    await page.getByRole('link', { name: /Resilience: tendon/ }).click()
    await expect(page.getByRole('heading', { name: 'Resilience', level: 1 })).toBeVisible()
    await expect(page.getByText('No check-ins yet')).toBeVisible()

    await page.getByRole('button', { name: 'Check in' }).first().click()
    await page.getByLabel('Area', { exact: true }).selectOption('elbow')
    await page.getByLabel('A sudden pop or snap').check()
    await page.getByRole('button', { name: 'Save check-in' }).click()
    await expect(page.getByRole('alert').getByText('Exercises loading the elbow are paused')).toBeVisible()
    await page.getByRole('button', { name: 'Understood' }).click()

    await expect(page.getByRole('alert').getByText('Stop loading the elbow')).toBeVisible()
    await expect(page.getByText('Elbow · 0/10')).toBeVisible()
    await expect(page.getByText(/warning signs noted/)).toBeVisible()
    const flagged = page.getByTestId('body-figure').locator('[data-tendon="elbow"][data-flagged="true"]')
    await expect(flagged.locator('path[stroke-dasharray]')).toHaveCount(4)


    // The runner flags bench (heavy triceps-tendon load) but not squat.
    await startLift(page, 'Bench', 'Bench press')
    await expect(page.getByRole('alert').filter({ hasText: 'This exercise loads a paused area' })).toBeVisible()
    const notice = page.getByRole('alert').filter({ hasText: 'This exercise loads a paused area' })
    await notice.getByRole('button', { name: 'Swap exercise' }).click()
    const swapSheet = page.getByRole('dialog', { name: 'Swap Bench press' })
    await expect(swapSheet).toBeVisible()
    // Only alternatives that avoid the paused area are offered; close matches that load it are named.
    await expect(swapSheet.getByText('Also loads the affected area')).toBeVisible()
    await expect(swapSheet.getByText(/Closest matches that avoid the areas you flagged/)).toBeVisible()
    await page.keyboard.press('Escape')

    // Home reflects it too.
    await page.goto('/')
    await expect(page.getByRole('link', { name: /Resilience: tendon/ })).toContainText('Stop loading the elbow')
  })

  test('a calm follow-up lifts the pause; check-ins can be deleted permanently', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/resilience')
    await page.getByRole('button', { name: 'Check in' }).first().click()
    await page.getByLabel('Area', { exact: true }).selectOption('knee')
    await page.getByLabel('Getting worse each workout').check()
    await page.getByRole('button', { name: 'Save check-in' }).click()
    await page.getByRole('button', { name: 'Understood' }).click()
    await expect(page.getByRole('alert').getByText('Stop loading the knee')).toBeVisible()

    // Pain 3 does not clear a stop.
    await page.getByRole('button', { name: 'Check in' }).first().click()
    await page.getByLabel('Area', { exact: true }).selectOption('knee')
    await page.getByTestId('pain-stepper').getByRole('textbox').fill('3')
    await page.getByTestId('pain-stepper').getByRole('textbox').press('Enter')
    await page.getByRole('button', { name: 'Save check-in' }).click()
    await expect(page.getByRole('alert').getByText('Stop loading the knee')).toBeVisible()

    // A calm check-in (pain ≤ 2, no warning signs) does.
    await page.getByRole('button', { name: 'Check in' }).first().click()
    await page.getByLabel('Area', { exact: true }).selectOption('knee')
    await page.getByRole('button', { name: 'Save check-in' }).click()
    await expect(page.getByText('Stop loading the knee')).toHaveCount(0)
    expect(await symptomsInDb(page)).toHaveLength(3)

    await page.getByRole('button', { name: 'Delete check-in permanently' }).first().click()
    await expect(page.getByText('Check-in deleted permanently.')).toBeVisible()
    expect(await symptomsInDb(page)).toHaveLength(2)
    // The calm one is gone, so the pause is back, until the check-in is.
    await expect(page.getByRole('alert').getByText('Stop loading the knee')).toBeVisible()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(page.getByText('Stop loading the knee')).toHaveCount(0)
    expect(await symptomsInDb(page)).toHaveLength(3)
  })

  test('a check-in asks for what is missing where it is missing', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/resilience')
    await page.getByRole('button', { name: 'Check in' }).first().click()
    const sheet = page.getByRole('dialog', { name: 'How does it feel?' })
    await sheet.getByRole('button', { name: 'Save check-in' }).click()
    await expect(sheet.getByText('Choose the area.')).toBeVisible()
    await expect(sheet.getByLabel('Area', { exact: true })).toBeFocused()
    await sheet.getByLabel('Area', { exact: true }).selectOption('elbow')
    const pain = sheet.getByTestId('pain-stepper').getByRole('textbox')
    await pain.fill('')
    await sheet.getByRole('button', { name: 'Save check-in' }).click()
    await expect(sheet.getByText('Enter 0 to 10.')).toBeVisible()
    expect(await symptomsInDb(page)).toHaveLength(0)
    await pain.fill('1')
    await sheet.getByRole('button', { name: 'Save check-in' }).click()
    await expect(page.getByText('Check-in saved.')).toBeVisible()
    expect(await symptomsInDb(page)).toHaveLength(1)
  })

  test('conditioning session: tempo guide and one-tap symptom check feed the safety gate', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/resilience')
    await expect(page.getByText(/Supports your (bench|squat|deadlift)/).first()).toBeVisible()
    await page.getByRole('button', { name: 'Start conditioning' }).click()
    const check = page.getByRole('region', { name: 'Symptom check-in' })
    await expect(check).toBeVisible()
    await check.getByRole('button', { name: '0 None' }).click()
    await expect(page.getByText('Noted.', { exact: true })).toBeVisible()
    await expect(check.getByRole('button', { name: '0 None' })).toHaveAttribute('aria-pressed', 'true')

    // Correcting the quick check replaces the record; moderate pain cautions the area.
    await check.getByRole('button', { name: '3–4 Moderate' }).click()
    await expect(page.getByText(/keep it easy/)).toBeVisible()
    const rows = await symptomsInDb(page)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ pain: 4, phase: 'during' })
    await expect(
      page.getByRole('alert').filter({ hasText: /High load on an area you flagged|Hold loads today/ }).or(page.getByText('Hold loads today')),
    ).toBeVisible()
    await expectNoHorizontalOverflow(page, 'conditioning runner')
  })

  test('tempo exercises show eccentric/pause/concentric boxes in the runner', async ({ page }) => {
    await onboardSkipping(page)
    await startLift(page, 'Bench', 'Bench press')
    await page.getByRole('button', { name: 'Add', exact: true }).first().click()
    await page.getByRole('searchbox', { name: 'Search exercises' }).fill('heavy-slow')
    await page.getByRole('button', { name: /Leg press, heavy-slow/ }).click()
    await expect(page.getByRole('heading', { name: 'Leg press, heavy-slow (3-0-3)', level: 1 })).toBeVisible()
    const tempo = page.getByRole('group', { name: 'Tempo 3-0-3-0' })
    await expect(tempo).toBeVisible()
    await expect(tempo.getByText('Eccentric')).toBeVisible()
    await expect(tempo.getByText('Concentric')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Pace me' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Symptom check-in' })).toContainText('knee')
  })

  test('a self-set avoid restriction blocks the exercise in the runner', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/settings/restrictions')
    await expect(page.getByText('No restrictions')).toBeVisible()
    await page.getByRole('button', { name: 'Add restriction' }).click()
    await page.getByRole('radio', { name: 'Self-set' }).click()
    await page.getByRole('button', { name: 'Save restriction' }).click()
    await expect(page.getByText('Choose at least one area, or an exercise below.')).toBeInViewport()
    await page.getByRole('button', { name: 'Exercise', exact: true }).click()
    const picker = page.getByRole('dialog', { name: 'Choose exercise' })
    await picker.getByRole('searchbox', { name: 'Search exercises' }).fill('back squat')
    await picker.getByRole('button', { name: /^Back squat/ }).first().click()
    await expect(page.getByRole('button', { name: 'Remove Back squat' })).toBeVisible()
    await page.getByRole('button', { name: 'Save restriction' }).click()
    await expect(page.getByText('Restriction saved. Plans will respect it.')).toBeVisible()
    await expect(page.getByText(/Self-set · since/)).toBeVisible()
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(page.getByText('No restrictions')).toBeVisible()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(page.getByText(/Self-set · since/)).toBeVisible()

    await startLift(page, 'Squat', 'Back squat')
    await expect(page.getByRole('alert').filter({ hasText: 'Restricted exercise' })).toBeVisible()
  })

  test('resilience screen has no axe violations and fits 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 })
    await onboardSkipping(page)
    await page.goto('/resilience')
    await expect(page.getByRole('heading', { name: 'Resilience', level: 1 })).toBeVisible()
    await expectNoHorizontalOverflow(page, '/resilience')
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
    await page.goto('/settings/restrictions')
    await expectNoHorizontalOverflow(page, '/settings/restrictions')
  })
})
