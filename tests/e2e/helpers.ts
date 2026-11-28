import { expect, type Page } from '@playwright/test'

/** Completes onboarding with every optional step skipped. */
export async function onboardSkipping(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByRole('button', { name: 'Continue' }).click() // goal (default APEX)
  await page.getByRole('button', { name: 'Skip for now' }).click() // about
  await page.getByRole('button', { name: 'Skip for now' }).click() // lifts
  await page.getByRole('button', { name: 'Continue' }).click() // equipment
  await page.getByRole('button', { name: 'Start training' }).click()
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
}

export async function onboardWithLifts(page: Page): Promise<void> {
  await page.goto('/')
  await page.getByRole('button', { name: 'Get started' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Body weight (lb)').fill('198')
  await page.getByRole('button', { name: '1–3 years' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('Weight (lb)').nth(1).fill('245')
  await page.getByLabel('Reps').nth(1).fill('5')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByText('Bench press 245×5')).toBeVisible()
  await page.getByRole('button', { name: 'Start training' }).click()
  await expect(page.getByRole('heading', { name: 'Today', level: 1 })).toBeVisible()
}

/** Asserts the page has no horizontal overflow at the current viewport. */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow, 'horizontal overflow in px').toBeLessThanOrEqual(0)
}
