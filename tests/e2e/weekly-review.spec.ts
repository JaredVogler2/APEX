import { expect, test, type Page } from '@playwright/test'
import { expectAccessible, expectNoHorizontalOverflow, onboardSkipping, onboardWithLifts, seedWorkouts, stalledBench } from './helpers'
import { connectDirect, openCoach, provider, textAnswer } from './provider'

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

  test('the athlete’s own AI gives a second opinion on the same facts, and its change can be tried', async ({ page, context }) => {
    const seen = await provider(context, (messages) => {
      const changes = [...messages.matchAll(/\\"ref\\":\\"(option:stall:bench\.\d+)\\",\\"what\\":\\"([^"\\]+)/g)]
      return textAnswer({
        finding: 'limiter:stall:bench',
        explanation: null,
        change: changes.find((m) => /back-off/i.test(m[2]!))![1]!,
        reasons: [{ text: 'Your bench press has had no new best for a while.', evidence: ['limiter:stall:bench'] }, { text: 'You will bench 995 lb.', evidence: ['lift:bench'] }],
        against: null,
        runnerUp: null,
        expect: 'A new best on the bench press.',
        sure: 'medium',
        alsoNoticed: null,
        wouldHelp: [],
      }, 'claude-sonnet-5-5')
    })
    await onboardWithLifts(page)
    await seedWorkouts(page, stalledBench())
    // Without an AI, only the end of the review mentions one.
    await page.goto('/review')
    await expect(page.getByRole('link', { name: 'Get a second opinion from your own AI' })).toBeVisible()
    await expect(page.getByTestId('second-opinion')).toHaveCount(0)

    await connectDirect(page, true)
    await openCoach(page)
    await card(page).click()
    const opinion = page.getByTestId('second-opinion')
    await expect(opinion).toContainText('Your AI gets the same facts without APEX’s answer')
    await expectAccessible(page)
    await opinion.getByRole('button', { name: 'Ask your AI' }).click()
    const consent = page.getByRole('dialog', { name: 'Before APEX asks the AI' })
    await expect(consent.getByTestId('ask-categories')).toHaveText('Training log and plan')
    expect(seen).toHaveLength(0)
    await consent.getByRole('button', { name: 'Ask', exact: true }).click()

    const answer = page.getByTestId('coach-answer')
    await expect(answer.getByTestId('answer-headline')).toHaveText('Your AI sees the same problem, but would try something else.')
    await expect(answer).toContainText('APEX’s own answer: your bench press has stopped improving.')
    // What isn't in the facts never reaches the athlete, and they read that something was left out.
    await expect(answer).not.toContainText('995')
    await expect(answer).toContainText('APEX left out one thing it said')
    expect(seen).toHaveLength(1)
    await expectAccessible(page)
    await expectNoHorizontalOverflow(page, 'second opinion')
    const proposal = page.getByTestId('proposal-card')
    await expect(proposal).toContainText(/back-off/i)
    await proposal.getByRole('button', { name: 'Accept' }).click()
    await page.getByRole('button', { name: 'Start change' }).click()
    await expect(proposal).toContainText('Accepted')

    // Back on the review: the opinion is there to read again, without paying twice.
    await openCoach(page)
    await card(page).click()
    await expect(opinion).toContainText('Your AI sees the same problem, but would try something else.')
    await expect(opinion.getByRole('button', { name: 'Ask again' })).toBeVisible()
    await expect(page.getByTestId('running-changes')).toContainText(/back-off/i)
    await expectAccessible(page)
    expect(seen).toHaveLength(1)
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
