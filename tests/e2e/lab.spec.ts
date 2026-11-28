import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow } from './helpers'

// Stage 10: the optional Strength lab (behind the "lab" flag, off by default).

async function loadDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({
    timeout: 30_000,
  })
}

async function turnOnLab(page: Page) {
  await page.goto('/settings')
  await page.getByRole('button', { name: /^Labs/ }).click()
  await page.getByRole('switch', { name: 'Strength lab' }).click()
  await page.getByRole('button', { name: 'Open Strength lab' }).click()
  await expect(page.getByRole('heading', { name: 'Strength lab', level: 1 })).toBeVisible()
}

/** Interventions (plan changes) stored in the demo database. */
async function planChanges(page: Page): Promise<{ kind: string; status: string }[]> {
  return page.evaluate(async () => {
    const req = indexedDB.open('apex-demo')
    const db: IDBDatabase = await new Promise((res, rej) => {
      req.onsuccess = () => res(req.result)
      req.onerror = () => rej(req.error)
    })
    const rows = await new Promise<{ kind: string; status: string }[]>((res) => {
      const r = db.transaction('interventions').objectStore('interventions').getAll()
      r.onsuccess = () => res(r.result as { kind: string; status: string }[])
    })
    db.close()
    return rows.map((x) => ({ kind: x.kind, status: x.status }))
  })
}

test.describe('Strength lab', () => {
  test('off by default; turned on from Settings → Labs; Equipment and Restrictions are listed', async ({
    page,
  }) => {
    await loadDemo(page)
    await page.goto('/progress')
    await expect(page.getByRole('heading', { name: 'Progress', level: 1 })).toBeVisible()
    await expect(page.getByTestId('lab-entry')).toHaveCount(0)
    await page.goto('/lab')
    await expect(page.getByTestId('lab-off')).toBeVisible()
    await page.goto('/settings')
    await expect(page.getByRole('button', { name: /^Equipment/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Restrictions/ })).toBeVisible()
    await turnOnLab(page)
    await page.goto('/progress')
    await page.getByTestId('lab-entry').click()
    await expect(page.getByRole('heading', { name: 'Strength lab', level: 1 })).toBeVisible()
  })

  test('an experiment changes the plan only on Start; pause/resume; revert rolls the change back; no network', async ({
    page,
  }) => {
    const urls: string[] = []
    page.on('request', (r) => urls.push(r.url()))
    await loadDemo(page)
    await turnOnLab(page)
    expect(await planChanges(page)).toEqual([])

    await page.getByRole('button', { name: 'New experiment' }).click()
    const sheet = page.getByRole('dialog', { name: 'New experiment' })
    // Paused bench is already the secondary bench work in this plan: nothing to test, not offered.
    await expect(sheet.getByRole('radio', { name: /Paused bench/ })).toHaveCount(0)
    await expect(sheet).toContainText('already in your plan')
    await sheet.getByRole('radio', { name: /Smaller bench press increments/ }).click()
    await expect(sheet.getByTestId('experiment-summary')).toContainText('changes your weekly plan')
    expect(await planChanges(page)).toEqual([]) // nothing yet
    await sheet.getByRole('button', { name: 'Start experiment' }).click()

    const card = page.getByTestId('experiment-card').first()
    await expect(card).toContainText('Smaller bench press increments')
    await expect(card).toContainText('plan changed')
    await expect(card).toContainText('Active')
    await expect(card.getByTestId('experiment-headline')).toContainText(
      'Not enough comparable sessions yet',
    )
    expect(await planChanges(page)).toEqual([{ kind: 'smaller-increments', status: 'active' }])

    await card.getByRole('button', { name: 'Pause' }).click()
    await expect(card).toContainText('Paused')
    await card.getByRole('button', { name: 'Resume' }).click()
    await expect(card).toContainText('Active')

    await card.getByRole('button', { name: 'Review early' }).click()
    const review = page.getByRole('dialog', { name: /^Review:/ })
    await expect(review.getByTestId('experiment-analysis')).toContainText('Not enough data yet')
    await review.getByRole('button', { name: /Revert — undo the plan change/ }).click()
    await expect(review).toHaveCount(0)
    expect(await planChanges(page)).toEqual([{ kind: 'smaller-increments', status: 'abandoned' }])
    await page.getByRole('button', { name: 'Finished (1)' }).click()
    await expect(page.getByTestId('experiment-card').first()).toContainText('Decision: reverted')

    const origin = new URL(page.url()).origin
    expect(urls.filter((u) => new URL(u).origin !== origin)).toEqual([])
  })

  test('plan comparison and exploratory links state their limits; accessible and fits 320 px', async ({
    page,
  }) => {
    await loadDemo(page)
    await turnOnLab(page)
    const compare = page.getByTestId('compare-plans')
    await compare.getByLabel('Alternative plan').selectOption('apex-4')
    await expect(compare.getByRole('row', { name: /Sessions per week/ })).toContainText('4')
    await expect(compare).toContainText('does not predict strength gains')
    await expect(page.getByTestId('transfer')).toContainText('Exploratory')
    let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(r.violations.map((v) => `lab: ${v.id}: ${v.nodes.length}`)).toEqual([])
    await page.getByRole('button', { name: 'New experiment' }).click()
    await expect(page.getByRole('dialog', { name: 'New experiment' })).toBeVisible()
    r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(r.violations.map((v) => `new: ${v.id}: ${v.nodes.length}`)).toEqual([])
    await page.keyboard.press('Escape')
  })

  test.describe('on a 320 px phone with a wide fallback font', () => {
    // Matches CI's wider system font; bypassCSP only to add the test stylesheet.
    test.use({ bypassCSP: true })
    test('the lab and the new-experiment sheet fit', async ({ page }) => {
      const wide =
        "*, *::before, *::after { font-family: 'DejaVu Sans', 'Verdana', sans-serif !important; }"
      await loadDemo(page)
      await turnOnLab(page)
      await page.setViewportSize({ width: 320, height: 720 })
      await page.reload()
      await page.addStyleTag({ content: wide })
      await expect(page.getByRole('heading', { name: 'Strength lab', level: 1 })).toBeVisible()
      await expectNoHorizontalOverflow(page, 'lab')
      await page.getByRole('button', { name: 'New experiment' }).click()
      await expect(page.getByRole('dialog', { name: 'New experiment' })).toBeVisible()
      await expectNoHorizontalOverflow(page, 'new experiment')
    })
  })
})
