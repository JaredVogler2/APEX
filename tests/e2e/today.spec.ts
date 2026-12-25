import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, loggedSets, onboardSkipping, onboardWithLifts } from './helpers'

const today = (page: Page) => page.getByTestId('today')
const exercises = (page: Page) => today(page).getByRole('list', { name: 'Exercises today' }).getByRole('listitem')

test.describe('Home is today’s workout', () => {
  test('exercises, weights and minutes are there, and Start is one tap', async ({ page }) => {
    await onboardWithLifts(page)
    await expect(today(page)).toContainText(/≈ \d+ min · \d+ exercises · 1 of 3 this week/)
    await expect(exercises(page).first()).toContainText('Bench press')
    await expect(exercises(page).first()).toContainText(/\d+ × \d+ @ \d+/)
    await expectAccessible(page)
    await expectNoHorizontalOverflow(page, 'Home')
    const names = await exercises(page).locator('.block').first().allInnerTexts()
    await page.getByTestId('start-today').click()
    await expect(page).toHaveURL(/\/session\//)
    await expect(page.getByRole('heading', { level: 1, name: names[0]! })).toBeVisible()
    // While it runs, Home leads back to it instead of offering a second one.
    await page.getByRole('button', { name: 'Minimize workout' }).click()
    await page.getByRole('link', { name: 'Home', exact: true }).first().click()
    await expect(today(page)).toContainText('In progress')
    await expect(page.getByTestId('start-today')).toHaveCount(0)
    await page.getByRole('button', { name: 'Resume workout' }).click()
    await expect(page).toHaveURL(/\/session\//)
  })

  test('less time and a run-down day change the workout with one tap, and back', async ({ page }) => {
    await onboardWithLifts(page)
    const rows = exercises(page)
    await expect(rows.first()).toContainText('Bench press')
    const usual = await rows.allInnerTexts()
    await today(page).getByRole('radio', { name: '30 min' }).click()
    await expect(today(page)).toContainText('Time: 30 minutes, warm-up and rests included')
    await expect(today(page)).toContainText('Left out to fit 30 min')
    await expect.poll(() => rows.count()).toBeLessThan(usual.length)
    await today(page).getByRole('radio', { name: '50 min' }).click()
    await expect.poll(() => rows.allInnerTexts()).toEqual(usual)

    const runDown = today(page).getByRole('button', { name: 'Run down', exact: true })
    await runDown.click()
    await expect(runDown).toHaveAttribute('aria-pressed', 'true')
    await expect(today(page).getByRole('list', { name: 'About today' })).toContainText('Low readiness')
    await expect.poll(() => rows.allInnerTexts()).not.toEqual(usual)
    await runDown.click()
    await expect(runDown).toHaveAttribute('aria-pressed', 'false')
    await expect.poll(() => rows.allInnerTexts()).toEqual(usual)
  })

  test('something hurts: the check-in protects the area, and a warning sign pauses training', async ({ page }) => {
    await onboardWithLifts(page)
    await expect(exercises(page).first()).toContainText('Bench press')
    await today(page).getByRole('button', { name: 'Pain: something hurts' }).click()
    const checkin = page.getByRole('dialog', { name: 'How does it feel?' })
    await checkin.getByLabel('Area', { exact: true }).selectOption('elbow')
    await checkin.getByTestId('pain-stepper').getByRole('textbox').fill('8')
    await checkin.getByRole('button', { name: 'Save check-in' }).click()
    await page.getByRole('button', { name: 'Understood' }).click()
    // Nothing that loads the elbow is left, and the card says why.
    await expect.poll(async () => (await exercises(page).allInnerTexts()).join(' ')).not.toContain('Bench press')
    await expect(today(page).getByRole('list', { name: 'About today' })).toContainText(/Bench press → .+: easier on your elbow after your check-in\./)
    await expectAccessible(page)
  })

  test('one exercise can be swapped for today from its row, with Undo', async ({ page }) => {
    await onboardWithLifts(page)
    const row = exercises(page).filter({ hasText: /row|pulldown|pushdown/i }).first()
    const before = (await row.innerText()).split('\n')[0]!
    await row.getByRole('button').click()
    const sheet = page.getByRole('dialog', { name: `Change ${before}` })
    await sheet.getByRole('button', { name: 'Leave it out today' }).click()
    await expect(exercises(page).filter({ hasText: before })).toHaveCount(0)
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(exercises(page).filter({ hasText: before })).toHaveCount(1)
  })

  test('after the workout, Home says it is done and what comes next', async ({ page }) => {
    await onboardWithLifts(page)
    await page.getByTestId('start-today').click()
    await page.getByTestId('log-set').click()
    await expect(loggedSets(page)).toHaveCount(1)
    await page.getByRole('button', { name: 'Workout menu' }).click()
    await page.getByRole('button', { name: /Finish workout/ }).click()
    await page.getByRole('button', { name: 'Out of time' }).click()
    await page.getByRole('button', { name: 'Finish and review' }).click()
    await page.getByRole('link', { name: 'Home', exact: true }).first().click()
    await expect(today(page)).toContainText('Done for today')
    await expect(today(page)).toContainText(/1 of 3 this week/)
    await expect(today(page)).toContainText('Next time: Deadlift + bench volume')
    await expect(page.getByTestId('start-today')).toHaveCount(0)
    await expectAccessible(page)
    // Never a dead end: a second workout is one tap away.
    await today(page).getByRole('button', { name: 'Do another workout' }).click()
    await expect(page.getByTestId('start-today')).toBeVisible()
  })

  test('a new athlete sees what the first weeks bring instead of empty numbers', async ({ page }) => {
    await onboardSkipping(page)
    const first = page.getByTestId('first-weeks')
    await expect(first).toContainText('Your first workout')
    await expect(first).toContainText('All three lifts')
    await expect(today(page)).toContainText('First time: start light and work up.')
    await page.getByTestId('start-today').click()
    // No weight is known, so the first warm-ups find it.
    await expect(page.getByRole('button', { name: /^Warm-up, set 1:/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Warm-up, set 3:/ })).toBeVisible()
  })
})
