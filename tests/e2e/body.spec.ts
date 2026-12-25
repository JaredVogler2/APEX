import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow, onboardSkipping } from './helpers'

async function dbRows(page: Page, store: string): Promise<Record<string, unknown>[]> {
  return page.evaluate(async (name) => {
    const req = indexedDB.open('apex')
    const db: IDBDatabase = await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const rows = await new Promise<Record<string, unknown>[]>((res) => {
      const r = db.transaction(name).objectStore(name).getAll()
      r.onsuccess = () => res(r.result as Record<string, unknown>[])
    })
    db.close()
    return rows
  }, store)
}

test.describe('body composition and FFMI', () => {
  test('imperial FFMI calculator computes, estimates with a tape and saves to the tracker', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/progress/body')
    await expect(page.getByRole('heading', { name: 'Body', level: 1 })).toBeVisible()
    await page.getByRole('radio', { name: 'Calculator' }).click()
    await expect(page.getByRole('heading', { name: 'FFMI calculator' })).toBeVisible()
    await expect(page.getByText('Enter your height.')).toBeVisible()

    await page.getByLabel('Feet').fill('5')
    await page.getByLabel('Inches').fill('11')
    await page.getByLabel('Weight (lb)').fill('200')
    await page.getByLabel('Body fat (%)').fill('15')
    // 200 lb, 15%, 5′11″ → FFMI 23.7, normalized 23.7 (golden in unit tests)
    await expect(page.getByTestId('ffmi-normalized')).toHaveText('23.7')
    await expect(page.getByText(/Lean 170 lb/)).toBeVisible()
    await expect(page.getByText(/Fat 30 lb/)).toBeVisible()

    // Tape estimate fills body fat and switches the method.
    await page.getByRole('button', { name: /Estimate with a tape measure/ }).click()
    await page.getByRole('radio', { name: "Men's", exact: true }).click()
    await page.getByLabel('Neck (in)').fill('15')
    await page.getByLabel('Waist (in)').fill('34')
    await expect(page.getByText('≈ 17.1% body fat')).toBeVisible()
    await page.getByRole('button', { name: 'Use estimate' }).click()
    await expect(page.getByLabel('Body fat (%)')).toHaveValue('17.1')
    await expect(page.getByLabel('Measured with')).toHaveValue('tape')

    await page.getByRole('button', { name: 'Save to tracker' }).click()
    await expect(page.getByText('Saved to your body-composition tracker.')).toBeVisible()
    const comps = await dbRows(page, 'bodyComps')
    expect(comps).toHaveLength(1)
    expect(comps[0]).toMatchObject({ bodyFatPct: 17.1, method: 'tape', weightEntered: { value: 200, unit: 'lb' } })
    const [profile] = await dbRows(page, 'profiles')
    expect(profile!.heightCm).toBeCloseTo(180.3, 1)

    // The tracker shows it, with charts.
    await page.getByRole('radio', { name: 'Composition' }).click()
    // 200 lb at 17.1% → lean 75.21 kg → FFMI 23.12, normalized 23.10
    await expect(page.getByTestId('ffmi-latest')).toHaveText('23.1')
    await expect(page.getByText('FFMI trend')).toBeVisible()
    await expect(page.getByText('Fat', { exact: true })).toBeVisible()
    await page.getByRole('radio', { name: 'Fat mass (lb)' }).click()
    await expect(page.getByRole('img', { name: /Fat mass over 1 entries/ })).toBeVisible()
    await expectNoHorizontalOverflow(page, 'composition')
  })

  test('log a measurement without weight: uses the nearest weigh-in; delete with undo', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/progress/body')
    const input = page.getByTestId('body-stepper').getByRole('textbox')
    await input.fill('190')
    await input.press('Enter')
    await page.getByRole('button', { name: 'Save weigh-in' }).click()
    await expect(page.getByText('Body weight saved.')).toBeVisible()

    await page.getByRole('radio', { name: 'Composition' }).click()
    await expect(page.getByText('Add your height to see FFMI')).toBeVisible()
    await page.getByLabel('Feet').fill('5')
    await page.getByLabel('Inches').fill('9')
    await page.getByRole('button', { name: 'Save height' }).click()
    await expect(page.getByText('Height saved.')).toBeVisible()

    await page.getByRole('button', { name: 'Log measurement' }).click()
    await page.getByLabel('Body fat (%)').fill('18')
    await page.getByLabel(/Skeletal muscle mass/).fill('88')
    await page.getByRole('button', { name: 'Save measurement' }).click()
    await expect(page.getByText('Body composition saved.')).toBeVisible()
    // 190 lb × 0.82 = 155.8 lb lean (70.67 kg) at 175.26 cm → FFMI 23.01, normalized 23.31
    await expect(page.getByTestId('ffmi-latest')).toHaveText('23.3')
    await expect(page.getByText(/190 lb \(weigh-in\)/)).toBeVisible()
    await expect(page.getByText('Muscle (scan)', { exact: true })).toBeVisible()
    await page.getByRole('radio', { name: 'Skeletal muscle' }).click()
    await expect(page.getByRole('img', { name: /Skeletal muscle mass over 1 scans/ })).toBeVisible()

    await page.getByRole('button', { name: /Delete body-composition entry/ }).click()
    await expect(page.getByText('No body-composition entries yet')).toBeVisible()
    await expect(page.getByText('Entry deleted.')).toBeVisible()
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.getByTestId('ffmi-latest')).toHaveText('23.3')
  })

  test('height in profile settings; metric users get cm; no axe violations', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/settings/profile')
    await page.getByLabel('Feet').fill('6')
    await page.getByLabel('Inches').fill('1')
    await expect.poll(async () => (await dbRows(page, 'profiles'))[0]!.heightCm).toBeCloseTo(185.4, 1)
    await page.getByRole('radio', { name: 'Kilograms (kg)' }).click()
    await expect(page.getByLabel('Centimetres')).toHaveValue('185')
    await page.goto('/progress/body?tab=ffmi')
    await expect(page.getByLabel('Weight (kg)')).toBeVisible()
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })
})
