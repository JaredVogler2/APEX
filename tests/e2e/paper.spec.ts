import { expect, test } from '@playwright/test'
import { expectNoHorizontalOverflow, offlineReady, onboardSkipping } from './helpers'

// Synthetic numbers and X marks on the rendered first page of public/apex-workout.pdf.
test('read a sheet offline, review, correct and save once to history', async ({
  page,
  context,
}) => {
  await onboardSkipping(page)
  await offlineReady(page)
  await context.setOffline(true)
  await page.goto('/train')
  await page.getByRole('link', { name: /Paper workout/ }).click()
  await page.getByText('What do the columns mean?').click()
  await expect(page.getByText(/If you did 8 and could have done 2 more/)).toBeVisible()
  await expectNoHorizontalOverflow(page)
  expect(
    await page.evaluate(async () => (await fetch('/apex-workout.pdf')).headers.get('content-type')),
  ).toContain('application/pdf')
  const sent: string[] = []
  page.on('request', (r) => {
    if (r.method() !== 'GET' || r.url().startsWith('https://')) sent.push(r.url())
  })
  await page.getByLabel('Choose workout photo').setInputFiles('tests/e2e/fixtures/paper.png')
  await expect(page.getByText('6 sets detected')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue('2025-12-15')
  await expect(page.getByLabel('Start time')).toHaveValue('15:40')
  await expect(page.getByLabel('Minutes')).toHaveValue('45')
  await expect(page.getByRole('combobox', { name: 'Units' })).toHaveValue('lb')
  const weight = page.getByLabel('Body weight (lb)')
  await expect(weight).toHaveValue('172.5')
  await weight.fill('173.5')
  const set = (n: number) => page.getByRole('group', { name: 'Set ' + n, exact: true })
  await expect(set(1).getByLabel('Exercise')).toHaveValue('bench-press')
  await expect(set(1).getByLabel('Set type')).toHaveValue('warmup')
  await expect(set(2).getByLabel('Exercise')).toHaveValue('repeat')
  await expect(set(2).getByLabel('Pain (0–10)')).toHaveValue('0')
  await expect(set(3).getByLabel('Load (lb)')).toHaveValue('252.5')
  await expect(set(4).getByLabel('Side')).toHaveValue('left')
  await expect(set(5).getByLabel('Side')).toHaveValue('right')
  await expect(set(6).getByLabel('Seconds')).toHaveValue('60')
  await page.getByLabel('Workout name').fill('Offline sheet')
  const save = page.getByRole('button', { name: 'Save workout' })
  await expect(save).toBeDisabled()
  await page.getByLabel(/I checked/).check()
  await set(2).getByLabel('Load (lb)').fill('215')
  await expect(save).toBeDisabled()
  await page.getByLabel(/I checked/).check()
  await save.click()
  await expect(page.getByRole('heading', { name: 'Offline sheet' })).toBeVisible()
  await expect(page.getByText(/215 lb/).first()).toBeVisible()
  await page.goto('/train/history')
  await expect(page.getByRole('button', { name: /Offline sheet/ })).toHaveCount(1)
  await page.goto('/progress/body')
  await expect(page.getByRole('listitem').filter({ hasText: '173.5 lb' })).toHaveCount(1)
  expect(sent).toEqual([])
})

test('handle unreadable and unaligned photos without saving a workout', async ({ page }) => {
  await onboardSkipping(page)
  await page.goto('/train/paper')
  const input = page.getByLabel('Choose workout photo')
  await input.setInputFiles({
    name: 'bad.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('not an image'),
  })
  await expect(page.getByText(/Could not read this photo/)).toBeVisible()
  await input.setInputFiles({
    name: 'empty.png',
    mimeType: 'image/png',
    buffer: await page.screenshot(),
  })
  await expect(page.getByText(/Couldn’t locate/)).toBeVisible()
  await page.getByRole('button', { name: 'Start over' }).click()
  await page.getByRole('button', { name: 'Discard draft' }).click()
  await page.goto('/train/history')
  await expect(page.getByText('No workouts yet')).toBeVisible()
})
