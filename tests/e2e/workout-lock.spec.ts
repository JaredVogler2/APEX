import { expect, test } from '@playwright/test'
import { onboardSkipping } from './helpers'

test('a late workout lock is released after minimizing the runner', async ({ page }) => {
  await page.addInitScript(() => {
    const locks = navigator.locks
    const request = locks.request.bind(locks)
    let delayed = false
    locks.request = <T>(
      name: string,
      options: LockOptions | LockGrantedCallback<T>,
      acquired?: LockGrantedCallback<T>,
    ) => {
      if (typeof options === 'function') return request(name, options)
      if (!acquired) throw new TypeError('Missing lock callback')
      if (name !== 'apex-active-workout' || delayed) return request(name, options, acquired)
      delayed = true
      return request(name, options, async (lock) => {
        document.documentElement.dataset.lockPending = 'true'
        await new Promise<void>((done) =>
          window.addEventListener('release-test-lock', () => done(), { once: true }),
        )
        return acquired(lock)
      })
    }
  })
  await onboardSkipping(page)
  await page.goto('/train')
  await page.getByRole('button', { name: 'Bench', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-lock-pending', 'true')
  const workoutURL = page.url()
  await page.getByRole('button', { name: 'Minimize workout' }).click()
  await expect(page).toHaveURL(/\/train$/)
  await page.evaluate(() => window.dispatchEvent(new Event('release-test-lock')))
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await navigator.locks.query()).held?.filter(
            (lock) => lock.name === 'apex-active-workout',
          ).length,
      ),
    )
    .toBe(0)
  await page.goBack()
  await expect(page).toHaveURL(workoutURL)
  await expect(page.getByTestId('log-set')).toBeEnabled()
})

test('without Web Locks a second tab waits for an explicit takeover', async ({ page, context }) => {
  await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  await onboardSkipping(page)
  await page.goto('/train')
  await page.getByRole('button', { name: 'Bench', exact: true }).click()
  await expect(page.getByTestId('log-set')).toBeEnabled()
  const second = await context.newPage()
  await second.goto(page.url())
  await expect(second.getByTestId('log-set')).toBeDisabled()
  await expect(second.getByText('This workout is open in another tab')).toBeVisible()
  await expect(page.getByTestId('log-set')).toBeEnabled()
  await second.getByRole('button', { name: 'Use this tab' }).click()
  await expect(second.getByTestId('log-set')).toBeEnabled()
  await expect(page.getByText('Workout opened in another tab')).toBeVisible()
  await expect(page.getByTestId('log-set')).toBeDisabled()
})
