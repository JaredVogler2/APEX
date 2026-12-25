import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { loggedSets, offlineReady, onboardSkipping, onboardWithLifts } from './helpers'

async function startBench(page: Page) {
  await page.goto('/train')
  await page.getByRole('button', { name: 'Bench', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
}

async function setWeight(page: Page, value: string) {
  const input = page.getByTestId('load-stepper').getByRole('textbox')
  await input.fill(value)
  await input.press('Enter')
}

async function setsInDb(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const req = indexedDB.open('apex')
    const db: IDBDatabase = await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const n = await new Promise<number>((res) => {
      const r = db.transaction('sets').objectStore('sets').getAll()
      r.onsuccess = () =>
        res((r.result as { deletedAt: number | null }[]).filter((s) => s.deletedAt === null).length)
    })
    db.close()
    return n
  })
}

test.describe('workout execution', () => {
  test('log sets, survive reload mid-rest, finish and review', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    await expect(page.getByText('No comparable sets yet')).toBeVisible()
    await setWeight(page, '135')
    await expect(page.getByText(/45 per side/)).toBeVisible()
    await page.getByTestId('log-set').click()
    await expect(page.getByRole('region', { name: 'Rest timer' })).toBeVisible()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()

    // Reload mid-rest: sets and the deadline-based timer persist.
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Rest timer' })).toBeVisible()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    expect(await setsInDb(page)).toBe(1)

    // Weight carries over from the set just done.
    await expect(page.getByTestId('load-stepper').getByRole('textbox')).toHaveValue('135')
    await page.getByRole('button', { name: 'Add 15 seconds' }).click()
    await page.getByRole('button', { name: 'Skip' }).click()
    await expect(page.getByRole('region', { name: 'Rest timer' })).toHaveCount(0)
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Set 3 of 3')).toBeVisible()
    await page.getByRole('button', { name: '1 reps in reserve' }).click()
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Every planned exercise is done')).toBeVisible()

    await page.getByRole('button', { name: 'Finish workout' }).click()
    await page.getByRole('button', { name: 'Finish and review' }).click()
    await expect(page.getByRole('heading', { name: 'Bench session', level: 1 })).toBeVisible()
    await expect(page.getByText('Where the time went')).toBeVisible()
    await expect(page.getByRole('button', { name: /Edit set 3/ })).toContainText('RIR 1')
    // First exposure is never a PR.
    await expect(page.getByText('none this time')).toBeVisible()
  })

  test('a rapid double tap logs exactly one set', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    await setWeight(page, '95')
    await page.getByTestId('log-set').dblclick()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    await page.waitForTimeout(400)
    expect(await setsInDb(page)).toBe(1)
  })

  test('undo removes the last set; baseline seeds a rounded-down starting weight', async ({
    page,
  }) => {
    await onboardWithLifts(page) // bench baseline 245 × 5
    await startBench(page)
    // 245×5 → e1RM 285.8; 5 reps @ RIR 2 → 231.8 → rounded down to 230 (plates)
    await expect(page.getByTestId('load-stepper').getByRole('textbox')).toHaveValue('230')
    await expect(page.getByText(/estimated from your self-reported set/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Undo last set' })).toBeDisabled()
    await setWeight(page, '225')
    await page.getByRole('button', { name: '2 reps in reserve' }).click()
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    await page.getByRole('button', { name: 'Undo last set' }).click()
    await expect(page.getByText('Set 1 of 3')).toBeVisible()
    expect(await setsInDb(page)).toBe(0)
    // What was entered is still there to correct, and the set can come back as it was.
    await expect(page.getByTestId('load-stepper').getByRole('textbox')).toHaveValue('225')
    await expect(page.getByRole('button', { name: '2 reps in reserve' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Put it back' }).click()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    expect(await setsInDb(page)).toBe(1)
    await expect(loggedSets(page)).toHaveAccessibleName(/^Set 1: 225 lb × 5/)
  })

  test('timed hold, add exercise, swap, and skip with reason', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    await page.getByRole('button', { name: 'Add', exact: true }).first().click()
    await page.getByRole('searchbox', { name: 'Search exercises' }).fill('spanish')
    await page.getByRole('button', { name: /Spanish squat hold/ }).click()
    await expect(page.getByRole('heading', { name: 'Spanish squat hold', level: 1 })).toBeVisible()
    // Five seconds to get into position, or no waiting at all.
    await page.getByRole('button', { name: 'Start hold' }).click()
    await expect(page.getByText('Get set')).toBeVisible()
    await page.getByRole('button', { name: 'Start now' }).click()
    await page.waitForTimeout(1200)
    await page.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(page.getByText('Timed by APEX')).toBeVisible()
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Set 2 of 2')).toBeVisible()

    // Swap back on the bench slot
    await page
      .getByRole('navigation', { name: 'Exercises in this workout' })
      .getByRole('button', { name: /Bench press/ })
      .click()
    await page.getByRole('button', { name: 'Swap exercise' }).click()
    await page.getByRole('button', { name: /Dumbbell bench press/ }).click()
    await expect(
      page.getByRole('heading', { name: 'Dumbbell bench press', level: 1 }),
    ).toBeVisible()
    await expect(
      page
        .getByRole('navigation', { name: 'Exercises in this workout' })
        .getByRole('button', { name: /Bench press/ })
        .first(),
    ).toHaveClass(/line-through/)

    await page.getByRole('button', { name: 'Workout menu' }).click()
    await page.getByRole('button', { name: /Skip Dumbbell bench press/ }).click()
    await page.getByRole('button', { name: 'Equipment busy' }).click()
    await expect(page.getByText(/Spanish squat hold|Every planned exercise/).first()).toBeVisible()
  })

  test('loaded carries retain resistance and actual time through a correction and reload', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    await page.getByRole('button', { name: 'Add', exact: true }).first().click()
    await page.getByRole('searchbox', { name: 'Search exercises' }).fill('farmers walk')
    await page.getByRole('button', { name: /Farmer's carry/ }).click()
    await expect(page.getByRole('textbox', { name: 'Hold seconds' })).toBeEmpty()
    // Nothing to log without a time: the same button starts the clock instead.
    await expect(page.getByTestId('log-set')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Start carry/ })).toBeVisible()
    await setWeight(page, '40')
    const seconds = page.getByRole('textbox', { name: 'Hold seconds' })
    await seconds.fill('32')
    await seconds.press('Enter')
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    await expect(seconds).toBeEmpty()
    await loggedSets(page).click()
    const details = page.getByRole('dialog', { name: 'Set details' })
    await expect(details).toContainText('40 lb per hand')
    await details.getByRole('textbox', { name: 'Duration in seconds' }).fill('28')
    await details.getByRole('button', { name: 'Save details' }).click()
    await expect(details).toBeHidden()
    await page.reload()
    await loggedSets(page).click()
    await expect(details).toContainText('40 lb per hand · 28 s')
    await details.getByLabel('Pain or unusual discomfort').check()
    await details.getByRole('textbox', { name: 'Pain score' }).fill('4')
    await details.getByRole('button', { name: 'Save details' }).click()
    await page.getByRole('button', { name: 'Stop this exercise' }).click()
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Exercises in this workout' })
      .getByRole('button', { name: /Farmer's carry/ })).toHaveClass(/line-through/)
  })

  test('pause and resume separately from cancelling an empty workout', async ({ page }) => {
    await onboardSkipping(page)
    await page.setViewportSize({ width: 320, height: 568 })
    await startBench(page)
    const workoutUrl = page.url()
    const controls = page.getByRole('group', { name: 'Workout controls' })
    const pause = controls.getByRole('button', { name: 'Pause workout', exact: true })
    const resume = controls.getByRole('button', { name: 'Resume workout', exact: true })
    const cancelWorkout = controls.getByRole('button', { name: 'Cancel workout', exact: true })
    for (const button of [pause, cancelWorkout]) {
      await expect(button).toBeInViewport()
      const bounds = (await button.boundingBox())!
      expect(bounds.height).toBeGreaterThanOrEqual(44)
      expect(bounds.width).toBeGreaterThanOrEqual(44)
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(320)
    }
    await pause.click()
    await expect(page.getByText('Workout paused')).toBeVisible()
    await expect(page).toHaveURL(workoutUrl)
    await resume.click()
    await expect(page.getByText('Workout paused')).toBeHidden()
    await expect(page).toHaveURL(workoutUrl)
    await pause.click()
    const timer = page.getByText(/Paused · [\d:]+ active/)
    await expect(timer).toBeVisible()
    const pausedAt = await timer.textContent()
    await cancelWorkout.click()
    const cancel = page.getByRole('dialog', { name: 'Cancel workout?' })
    await expect(cancel.getByText(/zero logged sets/)).toBeVisible()
    await cancel.getByRole('button', { name: 'Keep workout open' }).click()
    await expect(page.getByText('Workout paused')).toBeVisible()
    await expect(timer).toHaveText(pausedAt!)
    await cancelWorkout.click()
    await cancel.getByRole('button', { name: 'Cancel workout', exact: true }).click()
    await expect(page).toHaveURL(/\/train$/)
    await page.goto('/train/history')
    await expect(page.getByRole('heading', { name: 'History', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /Bench session/ })).toHaveCount(0)
    await startBench(page)
  })

  test('keep logged sets when cancelling, then repeat the workout from history', async ({
    page,
  }) => {
    await onboardSkipping(page)
    await startBench(page)
    await setWeight(page, '115')
    await page.getByTestId('log-set').click()
    await page
      .getByRole('group', { name: 'Workout controls' })
      .getByRole('button', { name: 'Cancel workout', exact: true })
      .click()
    await page
      .getByRole('dialog', { name: 'Cancel workout?' })
      .getByRole('button', { name: 'Finish and keep sets' })
      .click()
    await page.getByRole('button', { name: 'Out of time' }).click()
    await page.getByRole('button', { name: 'Finish and review' }).click()
    await expect(page.getByText(/Ended early: time/)).toBeVisible()
    await page.goto('/train/history')
    await expect(page.getByRole('button', { name: /Bench session/ })).toBeVisible()
    await page.goto('/train')
    await page.getByRole('button', { name: /Repeat last workout/ }).click()
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    await expect(page.getByText(/115 lb × 5/).first()).toBeVisible()
  })

  test("switching exercises never seeds a draft from another exercise's history", async ({
    page,
  }) => {
    await onboardSkipping(page)
    await startBench(page)
    await setWeight(page, '135')
    await page.getByTestId('log-set').click()
    await page.getByRole('button', { name: 'Workout menu' }).click()
    await page.getByRole('button', { name: /Finish workout/ }).click()
    await page.getByRole('button', { name: 'Out of time' }).click()
    await page.getByRole('button', { name: 'Finish and review' }).click()
    await expect(page.getByText(/Ended early: time/)).toBeVisible()

    await startBench(page)
    await expect(page.getByText(/135 lb × 5/).first()).toBeVisible()
    await page.getByRole('button', { name: 'Add', exact: true }).first().click()
    await page.getByRole('searchbox', { name: 'Search exercises' }).fill('heavy-slow')
    await page.getByRole('button', { name: /Leg press, heavy-slow/ }).click()
    await expect(
      page.getByRole('heading', { name: 'Leg press, heavy-slow (3-0-3)', level: 1 }),
    ).toBeVisible()
    await expect(page.getByText('No comparable sets yet')).toBeVisible()
    await expect(page.getByRole('region', { name: 'Log a set' }).getByText('6–10 reps')).toBeVisible()
    await expect(page.getByTestId('load-stepper').getByRole('textbox')).not.toHaveValue('135')
    await expect(page.getByTestId('reps-stepper').getByRole('textbox')).toHaveValue('6')
  })

  test('the full gym flow works offline, including reload mid-session', async ({
    page,
    context,
  }) => {
    await onboardSkipping(page)
    await page.reload()
    await offlineReady(page)
    await context.setOffline(true)
    await startBench(page)
    await setWeight(page, '135')
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    await page.reload()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    await page.getByTestId('log-set').click()
    await expect(page.getByText('Set 3 of 3')).toBeVisible()
    await page.getByRole('button', { name: 'Workout menu' }).click()
    await page.getByRole('button', { name: /Finish workout/ }).click()
    await page.getByRole('button', { name: 'Finish and review' }).click()
    await expect(page.getByRole('heading', { name: 'Bench session', level: 1 })).toBeVisible()
    await context.setOffline(false)
  })

  test('only one tab can record a workout at a time', async ({ page, context }) => {
    await onboardSkipping(page)
    await startBench(page)
    const url = page.url()
    const second = await context.newPage()
    await second.goto(url)
    await expect(second.getByText('This workout is open in another tab')).toBeVisible()
    await expect(second.getByTestId('log-set')).toBeDisabled()
    await expect(second.getByRole('button', { name: 'Workout menu' })).toBeDisabled()
    await expect(second.getByRole('button', { name: 'Swap exercise' })).toBeDisabled()
    await second.getByRole('button', { name: 'Use this tab' }).click()
    await expect(second.getByTestId('log-set')).toBeEnabled()
    await expect(page.getByText('Workout opened in another tab')).toBeVisible()
  })

  test('runner is keyboard operable and has no serious axe violations', async ({ page }) => {
    await onboardSkipping(page)
    await startBench(page)
    await setWeight(page, '100')
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(
      r.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => v.id),
    ).toEqual([])
    await page.getByTestId('log-set').focus()
    await page.keyboard.press('Enter')
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
  })
})
