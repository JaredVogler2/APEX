import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow } from './helpers'

// Stage 13: contextual one-tap AI actions on every major screen, proactive local suggestions,
// workout state preserved, nothing sent without an explicit tap, per-question-type models.

// Built at runtime: no key-shaped literal exists in the repository (secret scan).
const KEY = ['sk', 'ant', 'api03', `${'ASKAPEX'.repeat(6)}Z9`].join('-')
const API = 'https://api.anthropic.com'
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, content-type, accept, anthropic-version, anthropic-beta, anthropic-dangerous-direct-browser-access',
}
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

/** A scripted provider that answers straight away (no tool call) and records every request. */
async function provider(context: BrowserContext): Promise<{ model: string }[]> {
  const seen: { model: string }[] = []
  await context.route(`${API}/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const body = JSON.parse(req.postData() ?? '{}') as { model: string }
    seen.push({ model: body.model })
    const answer = {
      kind: 'explanation',
      headline: 'Brace, tuck the elbows slightly, drive your feet.',
      summary: 'Mocked provider response for an end-to-end test.',
      points: [],
      proposalIds: [],
      followUps: [],
      needs: [],
    }
    await route.fulfill({
      status: 200,
      headers: { ...CORS, 'content-type': 'text/event-stream' },
      body:
        sse('message_start', {
          type: 'message_start',
          message: {
            id: 'msg_ask',
            type: 'message',
            role: 'assistant',
            model: body.model,
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 700, output_tokens: 1 },
          },
        }) +
        sse('content_block_start', {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        }) +
        sse('content_block_delta', {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: JSON.stringify(answer) },
        }) +
        sse('content_block_stop', { type: 'content_block_stop', index: 0 }) +
        sse('message_delta', {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: 30 },
        }) +
        sse('message_stop', { type: 'message_stop' }),
    })
  })
  return seen
}

async function loadDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({
    timeout: 30_000,
  })
}

/** In-app navigation (a reload would, correctly, forget a memory-only credential). */
async function nav(page: Page, name: 'Home' | 'Train' | 'Progress' | 'Coach') {
  await page.getByRole('link', { name, exact: true }).first().click()
}

async function startBench(page: Page) {
  await nav(page, 'Train')
  await page.getByRole('button', { name: 'Bench', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
}

async function finishBench(page: Page) {
  await startBench(page)
  for (let i = 0; i < 3; i++) {
    await page.getByTestId('log-set').click()
    if (i < 2) await page.getByRole('button', { name: 'Skip', exact: true }).click()
  }
  await expect(page.getByText('Every planned exercise is done')).toBeVisible()
  await page.getByRole('button', { name: 'Finish workout' }).click()
  await page.getByRole('button', { name: 'Finish and review' }).click()
  await expect(page.getByRole('heading', { name: 'Bench session', level: 1 })).toBeVisible()
}

const panel = (page: Page) => page.getByRole('dialog', { name: 'Ask APEX' })

/** Tap 1: Ask APEX. Tap 2: the first offered action. Returns the answer card. */
async function twoTaps(page: Page, scope = page.locator('body')) {
  await scope.getByRole('button', { name: 'Ask APEX', exact: true }).first().click()
  const list = panel(page).getByTestId('ask-intents')
  await expect(list.getByRole('button').first()).toBeVisible()
  await list.getByRole('button').first().click()
  const answer = panel(page).getByTestId('coach-answer')
  await expect(answer).toBeVisible({ timeout: 20_000 })
  return answer
}

function restSeconds(text: string): number {
  const m = text.match(/(\d+):(\d\d)/)
  if (!m) throw new Error(`no countdown in "${text}"`)
  return Number(m[1]) * 60 + Number(m[2])
}

test.describe('Ask APEX', () => {
  test('an answer is two taps away on every major screen — no typing, no AI, no network', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const urls: string[] = []
    page.on('request', (r) => urls.push(r.url()))
    await loadDemo(page)

    const screens: [string, () => Promise<void>][] = [
      ['home', async () => nav(page, 'Home')],
      ['train', async () => nav(page, 'Train')],
      ['plan', async () => void (await page.goto('/train/plan'))],
      ['progress', async () => nav(page, 'Progress')],
      ['lift', async () => void (await page.goto('/progress/lift/bench'))],
      ['resilience', async () => void (await page.goto('/resilience'))],
    ]
    for (const [name, open] of screens) {
      await open()
      const answer = await twoTaps(page)
      await expect(answer.getByTestId('answer-source'), name).toContainText('On-device summary')
      await page.keyboard.press('Escape')
      await expect(panel(page), name).toHaveCount(0)
    }

    // Session review (finished workout) and the live workout screen.
    await finishBench(page)
    await expect((await twoTaps(page)).getByTestId('answer-source')).toContainText('On-device')
    await page.keyboard.press('Escape')
    await startBench(page)
    await expect((await twoTaps(page)).getByTestId('answer-headline')).toContainText('Bench press')
    await page.keyboard.press('Escape')

    const origin = new URL(page.url()).origin
    expect(urls.filter((u) => new URL(u).origin !== origin)).toEqual([])
  })

  test.describe('on a 320 px phone with a wide fallback font', () => {
    // CI runners render system-ui with wider fonts (DejaVu Sans) than many desktops; inject it so a
    // local run catches what CI would. bypassCSP is needed only to add the test stylesheet.
    test.use({ bypassCSP: true })
    test('every header action fits, with a workout in progress (resume bar showing)', async ({
      page,
    }) => {
      const wide =
        "*, *::before, *::after { font-family: 'DejaVu Sans', 'Verdana', sans-serif !important; }"
      await loadDemo(page)
      await startBench(page)
      await page.setViewportSize({ width: 320, height: 720 })
      for (const path of [
        '/',
        '/train',
        '/train/plan',
        '/progress',
        '/progress/lift/bench',
        '/resilience',
        '/coach',
        '/settings/ai',
      ]) {
        await page.goto(path)
        await page.addStyleTag({ content: wide })
        if (!path.startsWith('/coach') && !path.startsWith('/settings'))
          await expect(
            page.getByRole('button', { name: 'Ask APEX', exact: true }).first(),
          ).toBeVisible()
        await expectNoHorizontalOverflow(page, path)
      }
    })
  })

  test('during a workout: opening and closing keeps the rest timer and unsaved entry; focus returns', async ({
    page,
  }) => {
    await loadDemo(page)
    await startBench(page)
    await page.getByTestId('log-set').click()
    const timer = page.getByRole('region', { name: 'Rest timer' })
    await expect(timer).toBeVisible()
    const reps = page.getByTestId('reps-stepper').getByRole('textbox')
    await reps.fill('7')
    await reps.press('Tab')
    const before = restSeconds(await timer.innerText())

    const ask = page.getByRole('button', { name: 'Ask APEX', exact: true })
    await ask.click()
    await panel(page)
      .getByRole('button', { name: /Technique cues/ })
      .click()
    await expect(panel(page).getByTestId('coach-answer')).toBeVisible()
    await page.waitForTimeout(1500)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)

    await expect(ask).toBeFocused()
    await expect(timer).toBeVisible()
    expect(restSeconds(await timer.innerText())).toBeLessThan(before)
    await expect(reps).toHaveValue('7')
    await expect(page.getByTestId('log-set')).toBeEnabled()
    await expect(page.getByText('Set 2 of 3')).toBeVisible()
    // The action list never covers the logging controls until opened, and the entry point is
    // in the header, away from them.
    const header = await ask.boundingBox()
    const log = await page.getByTestId('log-set').boundingBox()
    expect(header!.y + header!.height).toBeLessThan(log!.y)
  })

  test('For you: a finished workout suggests a review; Not now hides it; a tap reviews in place', async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const urls: string[] = []
    page.on('request', (r) => urls.push(r.url()))
    await loadDemo(page)
    await finishBench(page)
    await nav(page, 'Home')
    const forYou = page.getByTestId('for-you')
    const review = forYou.getByTestId('suggestion').filter({ hasText: 'Review “Bench session”' })
    await expect(review).toBeVisible()
    await review.getByRole('button', { name: 'Not now' }).click()
    await expect(review).toHaveCount(0)
    await page.reload()
    await expect(page.getByTestId('for-you')).toBeVisible()
    await expect(review).toHaveCount(0)

    // A newer workout is a new situation: suggested again, and one tap runs the review in place.
    await finishBench(page)
    await nav(page, 'Home')
    await expect(review).toBeVisible()
    await review.getByRole('button', { name: 'Review', exact: true }).click()
    const answer = panel(page).getByTestId('coach-answer')
    await expect(answer).toBeVisible()
    await expect(answer.getByTestId('answer-source')).toContainText('On-device')
    await page.keyboard.press('Escape')
    // Reviewed sessions are not suggested again.
    await expect(review).toHaveCount(0)
    await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible()

    const origin = new URL(page.url()).origin
    expect(urls.filter((u) => new URL(u).origin !== origin)).toEqual([])
  })

  test('with AI: nothing is sent on launch, set completion or suggestions; one tap + confirmation sends once with the quick model', async ({
    page,
    context,
  }) => {
    const seen = await provider(context)
    await loadDemo(page)
    await page.goto('/settings/ai')
    await page.getByRole('switch', { name: 'Use an AI coach' }).click()
    await page.getByRole('radio', { name: /Direct to Anthropic/ }).click()
    const risks = page.getByRole('dialog', { name: 'Direct connection risks' })
    await risks.getByText('I understand and accept these risks').click()
    await risks.getByRole('button', { name: 'Use direct connection' }).click()
    await page.getByLabel('Anthropic API key').fill(KEY)
    await page.getByRole('button', { name: 'Use for this session' }).click()
    await page.getByRole('switch', { name: 'Training summaries' }).click()
    await expect(page.getByTestId('ai-checklist')).toContainText('Ready to use')
    await page.getByText('Model per question type').click()
    await page.getByRole('button', { name: /Use suggested/ }).click()
    await expect(page.getByTestId('ai-status')).toContainText('Haiku 5.5 · Sonnet 5.5 · Opus 5.5')

    await nav(page, 'Home')
    await expect(page.getByTestId('for-you')).toBeVisible()
    await startBench(page)
    await page.getByTestId('log-set').click()
    await expect(page.getByRole('region', { name: 'Rest timer' })).toBeVisible()
    await page.waitForTimeout(500)
    expect(seen).toHaveLength(0)

    await page.getByRole('button', { name: 'Ask APEX', exact: true }).click()
    await expect(panel(page).getByTestId('ask-status')).toContainText(
      'Direct to Anthropic · Haiku 5.5 · Sonnet 5.5 · Opus 5.5',
    )
    await panel(page)
      .getByRole('button', { name: /Technique cues/ })
      .click()
    const confirm = page.getByRole('dialog', { name: 'Before APEX asks the AI' })
    await expect(confirm).toContainText(API)
    await expect(confirm).toContainText('Haiku 5.5')
    expect(seen).toHaveLength(0)
    await confirm.getByRole('button', { name: 'Ask' }).click()
    await expect(panel(page).getByTestId('answer-headline')).toHaveText(
      'Brace, tuck the elbows slightly, drive your feet.',
    )
    expect(seen).toEqual([{ model: 'claude-haiku-5-5' }])
    await page.keyboard.press('Escape')
    await expect(page.getByRole('region', { name: 'Rest timer' })).toBeVisible()
    expect(seen).toHaveLength(1)

    // Offline with AI configured: answered on the device at once — no request, no confirmation.
    await context.setOffline(true)
    await page.getByRole('button', { name: 'Ask APEX', exact: true }).click()
    await expect(panel(page).getByTestId('ask-status')).toContainText('Offline')
    await panel(page)
      .getByRole('button', { name: /Swap Bench press/ })
      .click()
    await expect(panel(page).getByTestId('answer-source')).toContainText('On-device summary')
    await expect(page.getByRole('dialog', { name: 'Before APEX asks the AI' })).toHaveCount(0)
    expect(seen).toHaveLength(1)
    await context.setOffline(false)
  })

  test('the panel and suggestions are accessible in light and dark, and work from the keyboard', async ({
    page,
  }) => {
    await loadDemo(page)
    await finishBench(page)
    await nav(page, 'Home')
    await expect(page.getByTestId('suggestion').first()).toBeVisible()
    for (const scheme of ['light', 'dark'] as const) {
      // Reload after switching so colour transitions are not measured mid-way.
      await page.emulateMedia({ colorScheme: scheme })
      await page.reload()
      await expect(page.getByTestId('suggestion').first()).toBeVisible()
      let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
      expect(r.violations.map((v) => `${scheme} home: ${v.id}: ${v.nodes.length}`)).toEqual([])
      const ask = page.getByTestId('for-you').getByRole('button', { name: 'Ask APEX', exact: true })
      await ask.focus()
      await page.keyboard.press('Enter')
      await expect(panel(page).getByTestId('ask-intents')).toBeVisible()
      r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
      expect(r.violations.map((v) => `${scheme} panel: ${v.id}: ${v.nodes.length}`)).toEqual([])
      await page.keyboard.press('Escape')
      await expect(panel(page)).toHaveCount(0)
      await expect(ask).toBeFocused()
    }
    await page.goto('/settings/ai')
    await page.getByRole('switch', { name: 'Use an AI coach' }).click()
    await page.getByText('Model per question type').click()
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(r.violations.map((v) => `settings: ${v.id}: ${v.nodes.length}`)).toEqual([])
    // A checklist step takes keyboard focus to its section.
    await page
      .getByTestId('ai-checklist')
      .getByRole('button', { name: 'Spending limits, complete' })
      .click()
    await expect(page.locator('#ai-budget')).toBeFocused()
  })
})
