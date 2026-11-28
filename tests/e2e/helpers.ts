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
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()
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
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()
}

/** Asserts the page has no horizontal overflow; names the widest offending elements if it does. */
export async function expectNoHorizontalOverflow(page: Page, where = page.url()): Promise<void> {
  const report = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth
    const overflow = document.documentElement.scrollWidth - vw
    const offenders: string[] = []
    if (overflow > 0) {
      const bad = Array.from(document.body.querySelectorAll<HTMLElement>('*')).filter((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.right > vw + 0.5 &&
          r.width > 0 &&
          getComputedStyle(el).position !== 'fixed' &&
          !el.closest('nav, [aria-live]')
        )
      })
      // Keep the innermost offenders (elements that do not contain another offender).
      for (const el of bad.filter((e) => !bad.some((o) => o !== e && e.contains(o))).slice(0, 6)) {
        const r = el.getBoundingClientRect()
        const label = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)
        offenders.push(
          `${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ').slice(0, 3).join('.')} right=${Math.round(r.right)} "${label}"`,
        )
      }
    }
    return { overflow, offenders }
  })
  expect(
    report.overflow,
    `horizontal overflow at ${where}: ${report.offenders.join(' | ')}`,
  ).toBeLessThanOrEqual(0)
}
