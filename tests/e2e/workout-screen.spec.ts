import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, loggedSets, onboardSkipping, onboardWithLifts } from './helpers'

const strip = (page: Page) => page.getByRole('navigation', { name: 'Exercises in this workout' })
const weight = (page: Page) => page.getByTestId('load-stepper').getByRole('textbox')

async function setWeight(page: Page, value: string) {
  await weight(page).fill(value)
  await weight(page).press('Enter')
}

async function startBench(page: Page) {
  await page.goto('/train')
  await page.getByRole('button', { name: 'Bench', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
}

async function addExercise(page: Page, search: string, name: RegExp) {
  await page.getByRole('button', { name: 'Add', exact: true }).first().click()
  await page.getByRole('searchbox', { name: 'Search exercises' }).fill(search)
  await page.getByRole('button', { name }).first().click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}

test.describe('the workout screen', () => {
  for (const [width, height] of [[390, 844], [390, 664], [375, 667], [320, 568]] as const) {
    test(`log, rest and undo stay in view at ${width} × ${height}`, async ({ page }) => {
      await onboardWithLifts(page)
      await page.setViewportSize({ width, height })
      await page.getByTestId('start-today').click()
      const log = page.getByTestId('log-set')
      const whole = async (what: ReturnType<Page['locator']>) => {
        const box = (await what.boundingBox())!
        expect(box.y).toBeGreaterThanOrEqual(0)
        expect(box.y + box.height).toBeLessThanOrEqual(height)
        expect(box.height).toBeGreaterThanOrEqual(44)
        expect(box.width).toBeGreaterThanOrEqual(44)
      }
      await whole(log)
      await log.click()
      const rest = page.getByRole('region', { name: 'Rest timer' })
      await expect(rest).toBeVisible()
      for (const what of [log, page.getByRole('button', { name: 'Undo last set' }), rest.getByRole('button', { name: 'Add 15 seconds' }), rest.getByRole('button', { name: 'Skip' })]) await whole(what)
      // The bar never covers the last input: everything can be scrolled into the open.
      await page.getByRole('region', { name: 'Log a set' }).evaluate((el) => el.scrollIntoView({ block: 'end' }))
      const reps = (await page.getByTestId('reps-stepper').boundingBox())!
      const bar = (await rest.boundingBox())!
      expect(reps.y + reps.height).toBeLessThanOrEqual(bar.y + 1)
      await expectNoHorizontalOverflow(page, `workout at ${width}`)
      await expectAccessible(page)
    })
  }

  test('the log button says what it will log, and what is missing', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    const log = page.getByTestId('log-set')
    await expect(log).toContainText('Enter the weight')
    await log.click()
    await expect(page.getByText('Enter the weight.', { exact: false }).first()).toBeVisible()
    await expect(weight(page)).toBeFocused()
    await setWeight(page, '135')
    await expect(log).toContainText('Log set 1')
    await expect(log).toContainText('135 lb × 5')
    await log.click()
    // It confirms in place, and a second tap in that moment does nothing.
    await expect(page.getByRole('button', { name: 'Logged', exact: true })).toBeDisabled()
    await expect(log).toContainText('Log set 2')
    await expect(loggedSets(page)).toHaveCount(1)
  })

  test('every set is in one row: correct one, leave one out, go straight to one, add one', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    await setWeight(page, '135')
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    await setWeight(page, '145')
    await page.getByTestId('log-set').click()
    await expect(loggedSets(page)).toHaveCount(2)

    // The first set, not only the last one. Its numbers are there with the sheet: filled in later, they
    // would overwrite what was typed in the meantime.
    const numbers = page.evaluate(() => new Promise<string[]>((done) => {
      new MutationObserver((_, seen) => {
        const fields = [...document.querySelectorAll<HTMLInputElement>('dialog[aria-label="Set details"] input[inputmode="decimal"]')]
        if (!fields.length) return
        seen.disconnect()
        done(fields.slice(0, 2).map((f) => f.value))
      }).observe(document.body, { childList: true, subtree: true })
    }))
    await loggedSets(page).first().click()
    expect(await numbers).toEqual(['135', '5'])
    const details = page.getByRole('dialog', { name: 'Set details' })
    await expect(details).toContainText('135 lb × 5')
    const reps = details.getByRole('textbox', { name: /^Reps/ })
    // Far too many, twice: the field shows what would be saved, not what was typed.
    for (const typed of ['900', '900']) {
      await reps.fill(typed)
      await reps.press('Enter')
      await expect(reps).toHaveValue('200')
    }
    await reps.fill('6')
    await details.getByRole('button', { name: 'Save details' }).click()
    await expect(loggedSets(page).first()).toHaveAccessibleName(/^Set 1: 135 lb × 6/)

    // One more set, opened from the plan and left out again.
    await page.getByRole('button', { name: 'Add a set' }).click()
    await expect(page.getByText('Set 3 of 4')).toBeVisible()
    await page.getByRole('button', { name: /^Set 4:/ }).click()
    const planned = page.getByRole('dialog', { name: 'Set 4 of 4' })
    await expectAccessible(page)
    await planned.getByRole('button', { name: 'Leave this set out' }).click()
    await expect(page.getByText('Set 3 of 3')).toBeVisible()
    await page.getByRole('button', { name: 'Undo', exact: true }).click()
    await expect(page.getByText('Set 3 of 4')).toBeVisible()
    await page.getByRole('button', { name: /^Set 4:/ }).click()
    await planned.getByRole('button', { name: 'Do this set next' }).click()
    await expect(page.getByText('Set 3 of 3')).toBeVisible()

    // Removing the first set keeps the second.
    await loggedSets(page).first().click()
    await details.getByRole('button', { name: 'Remove this set' }).click()
    await expect(loggedSets(page)).toHaveCount(1)
    await expect(loggedSets(page)).toHaveAccessibleName(/145 lb × 5/)
    await page.getByRole('button', { name: 'Put it back' }).click()
    await expect(loggedSets(page)).toHaveCount(2)
  })

  test('a weight changed once stays for the sets that follow', async ({ page }) => {
    await onboardWithLifts(page)
    await startBench(page)
    await expect(weight(page)).toHaveValue('230')
    await setWeight(page, '215')
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    await expect(weight(page)).toHaveValue('215')
  })

  test('a finished exercise opens again: look, correct, add a set, go on', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    await addExercise(page, 'plank', /^Plank/)
    await strip(page).getByRole('button', { name: /Bench press/ }).click()
    await setWeight(page, '135')
    for (let i = 1; i <= 3; i++) {
      await page.getByTestId('log-set').click()
      await expect(strip(page).getByRole('button', { name: /Bench press/ })).toContainText(`${i}/3`)
    }
    // It goes on by itself, and back is one tap.
    await expect(page.getByRole('heading', { level: 1, name: 'Plank' })).toBeVisible()
    await strip(page).getByRole('button', { name: /Bench press/ }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Bench press' })).toBeVisible()
    await expect(page.getByText('All planned sets are done.', { exact: false })).toBeVisible()
    await expect(loggedSets(page)).toHaveCount(3)
    await expect(page.getByTestId('log-set')).toContainText('Log extra set')
    await page.getByTestId('log-set').click()
    await expect(loggedSets(page)).toHaveCount(4)
    await page.getByRole('button', { name: 'Next exercise' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Plank' })).toBeVisible()
  })

  test('taking back the last set of an exercise opens it again', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    await setWeight(page, '135')
    for (let i = 2; i <= 3; i++) {
      await page.getByTestId('log-set').click()
      await expect(page.getByText(`Set ${i} of 3`)).toBeVisible()
    }
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Every planned exercise is done')).toBeVisible()
    await expect(loggedSets(page)).toHaveCount(3)
    await page.getByRole('button', { name: 'Undo last set' }).click()
    await expect(page.getByText('Set 3 of 3')).toBeVisible()
    await expect(weight(page)).toHaveValue('135')
  })

  test('a hold counts down first, counts up in large type, and can be stopped from anywhere', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    await addExercise(page, 'plank', /^Plank/)
    await page.clock.install()
    await page.getByRole('button', { name: /^Start hold/ }).click()
    await expect(page.getByText('Get set')).toBeVisible()
    await expect(page.getByRole('button', { name: /^Start now/ })).toBeVisible()
    await page.clock.runFor(5_100)
    await expect(page.getByText('Get set')).toHaveCount(0)
    await page.clock.runFor(20_000)
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    const seconds = page.getByRole('textbox', { name: 'Hold seconds' })
    await expect(seconds).toHaveValue(/^20/)
    await expect(page.getByText('Timed by APEX')).toBeVisible()
    await expect(page.getByTestId('log-set')).toContainText(/20(\.\d)? s/)
  })

  test('something hurts, from the menu: the check-in carries the workout, and the plan reacts', async ({ page }) => {
    await onboardWithLifts(page)
    await startBench(page)
    await page.getByRole('button', { name: 'Workout menu' }).click()
    await page.getByRole('button', { name: /Something hurts/ }).click()
    const checkin = page.getByRole('dialog', { name: 'How does it feel?' })
    await checkin.getByLabel('Area', { exact: true }).selectOption('shoulder')
    await checkin.getByTestId('pain-stepper').getByRole('textbox').fill('8')
    await checkin.getByRole('button', { name: 'Save check-in' }).click()
    await page.getByRole('button', { name: 'Understood' }).click()
    await expect(page.getByRole('alert').first()).toBeVisible()
    await expect(page.getByRole('heading', { level: 1, name: 'Bench press' })).toBeVisible()
  })
})
