import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectNoHorizontalOverflow } from './helpers'
import { API, connectDirect, CORS, KEY, openCoach, provider, textAnswer, toolUse, type Seen } from './provider'

/** A scripted provider: first a tool call, then an answer citing evidence from the tool result. */
const scriptedProvider = (context: BrowserContext): Promise<Seen[]> =>
  provider(context, (messages) => {
    if (!messages.includes('tool_result')) return toolUse('get_goal_status', {})
    const refs = [...messages.matchAll(/\\"ref\\":\\"((?:goal|set):[^"\\]+)\\"/g)].map((m) => m[1]!)
    return textAnswer({
      kind: 'explanation',
      headline: 'Your bench goal is closest; the total needs confirmed singles.',
      summary: 'Mocked provider response for an end-to-end test.',
      points: [
        {
          type: 'observation',
          text: 'Goal progress comes from confirmed singles.',
          evidence: [...refs.slice(0, 2), 'goal:does-not-exist'],
        },
      ],
      proposalIds: [],
      followUps: ['What should I test next?'],
      needs: [],
    })
  })

async function loadDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({
    timeout: 30_000,
  })
}

test.describe('coach', () => {
  test('starts a strength investigation from Progress and grounds one AI review in the two goals', async ({
    page,
    context,
  }) => {
    const seen = await provider(context, () => textAnswer({ pathRefs: [], alternativeRef: null, comparison: null, checkRef: null }, 'claude-sonnet-5-5'))
    await loadDemo(page)
    await connectDirect(page, true)
    await page.getByRole('link', { name: 'Progress', exact: true }).click()
    await page.getByRole('link', { name: /^Weak links/ }).click()
    const investigation = page.getByRole('region', { name: 'Investigate weak links' })
    await investigation.getByRole('button', { name: 'Ask APEX to investigate' }).click()
    const consent = page.getByRole('dialog', { name: 'Before APEX asks the AI' })
    await expect(consent.getByTestId('ask-categories')).toContainText('Training log and plan')
    expect(seen).toHaveLength(0)
    await consent.getByRole('button', { name: 'Ask', exact: true }).click()

    const answer = page.getByTestId('coach-answer')
    await expect(answer.getByTestId('answer-source')).toContainText('AI-generated · claude-sonnet-5-5')
    await expect(answer).toContainText('1,000 lb total')
    await expect(answer).toContainText('315 lb bench')
    expect(seen).toHaveLength(1)
    expect(seen[0]?.body.model).toBe('claude-sonnet-5-5')
    expect(JSON.stringify(seen[0]?.body.messages)).toContain('Strength goal investigation')
    expect(JSON.stringify(seen[0]?.body.messages)).toContain('1,000 lb total')
    expect(JSON.stringify(seen[0]?.body.messages)).toContain('315 lb bench')
  })

  test('without AI: on-device answers with evidence; an accepted proposal applies once, a declined one changes nothing', async ({
    page,
  }) => {
    const all: string[] = []
    page.on('request', (r) => all.push(r.url()))
    await loadDemo(page)
    await page.goto('/coach')
    await expect(page.getByRole('textbox', { name: 'Ask a question' })).toBeDisabled()
    await page
      .getByTestId('starter-intents')
      .getByRole('button', { name: /Best use of 50 minutes/ })
      .click()
    const answer = page.getByTestId('coach-answer')
    await expect(answer.getByTestId('answer-source')).toContainText(
      'On-device summary · no AI used',
    )
    await answer.getByTestId('evidence-chip').first().click()
    await expect(page.getByTestId('evidence-list')).toContainText('of 50 min')
    await page.getByRole('button', { name: 'Done' }).click()

    const card = page.getByTestId('proposal-card')
    await expect(card).toContainText('Proposed workout')
    await card.getByRole('button', { name: 'Accept' }).click()
    await page.getByRole('button', { name: 'Start workout' }).click()
    await expect(page.getByRole('heading', { name: 'Bench press', level: 1 })).toBeVisible()
    await page.goBack()
    await expect(page.getByTestId('proposal-card')).toContainText('Accepted')
    await expect(
      page.getByTestId('proposal-card').getByRole('button', { name: 'Accept' }),
    ).toHaveCount(0)

    // A second on-device answer while that workout runs: its proposal is declined → no change.
    await page.goto('/coach')
    await page
      .getByTestId('starter-intents')
      .getByRole('button', { name: /Why is my|Where am I on my goals/ })
      .first()
      .click()
    await expect(page.getByTestId('coach-answer')).toBeVisible()
    const declinable = page.getByTestId('proposal-card').filter({ hasText: 'Waiting for you' })
    if (await declinable.count()) {
      await declinable.first().getByRole('button', { name: 'Decline' }).click()
      await expect(page.getByTestId('proposal-card').filter({ hasText: 'Declined' })).toHaveCount(1)
    }
    const origin = new URL(page.url()).origin
    expect(all.filter((u) => new URL(u).origin !== origin)).toEqual([])
    await expectNoHorizontalOverflow(page, 'coach thread')
  })

  test('with AI: shows destination and data before the first request, runs a local tool, cites resolvable evidence', async ({
    page,
    context,
  }) => {
    const seen = await scriptedProvider(context)
    const all: { url: string; method: string; headers: Record<string, string> }[] = []
    page.on('request', (r) => all.push({ url: r.url(), method: r.method(), headers: r.headers() }))
    await loadDemo(page)
    await connectDirect(page, true)
    await openCoach(page)
    await page
      .getByTestId('starter-intents')
      .getByRole('button', { name: 'Where am I on my goals?' })
      .click()
    const sheet = page.getByRole('dialog', { name: 'Before APEX asks the AI' })
    await expect(sheet).toContainText(API)
    await expect(sheet.getByTestId('ask-categories')).toContainText('Training log and plan')
    await expect(sheet.getByTestId('ask-categories')).not.toContainText('Recovery')
    expect(seen).toHaveLength(0) // nothing sent before the athlete confirms
    await sheet.getByRole('button', { name: 'Ask' }).click()

    const answer = page.getByTestId('coach-answer')
    await expect(answer.getByTestId('answer-headline')).toHaveText(
      'Your bench goal is closest; the total needs confirmed singles.',
    )
    await expect(answer.getByTestId('answer-source')).toContainText(
      'AI-generated · claude-opus-5-5',
    )
    await expect(answer.getByTestId('answer-source')).toContainText(
      '1 unverifiable citation removed',
    )
    await answer.getByTestId('evidence-chip').first().click()
    await expect(
      page
        .getByTestId('evidence-list')
        .getByText(/Goal|Logged set/)
        .first(),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Done' }).click()

    expect(seen).toHaveLength(2)
    expect(seen.every((s) => s.url === `${API}/v1/messages`)).toBe(true)
    const tools = (seen[0]!.body.tools as { name: string }[]).map((t) => t.name)
    expect(tools).toContain('get_goal_status')
    expect(tools).not.toContain('get_recovery_profile')
    expect(JSON.stringify(seen[1]!.body.messages)).toContain('tool_result')
    expect(JSON.stringify(seen[1]!.body.messages)).toContain('apex_data category=\\"training\\"')
    // Static host only served files; the key went only to the provider.
    const origin = new URL(page.url()).origin
    for (const r of all.filter((x) => new URL(x.url).origin === origin)) {
      expect(r.method).toBe('GET')
      expect(JSON.stringify(r)).not.toContain(KEY)
    }

    // Asking again needs no second confirmation for the same destination and categories.
    await openCoach(page)
    await page
      .getByTestId('starter-intents')
      .getByRole('button', { name: 'Where am I on my goals?' })
      .click()
    await expect(page.getByTestId('coach-answer')).toBeVisible()
    expect(seen).toHaveLength(4)
  })

  test('with nothing shared, only the question leaves the device', async ({ page, context }) => {
    const seen = await scriptedProvider(context)
    await loadDemo(page)
    await connectDirect(page, false)
    await openCoach(page)
    await page
      .getByRole('textbox', { name: 'Ask a question' })
      .fill('How should I warm up for heavy singles?')
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(page.getByRole('dialog', { name: 'Before APEX asks the AI' })).toContainText(
      'Only your question',
    )
    await page.getByRole('button', { name: 'Ask', exact: true }).click()
    await expect(page.getByTestId('coach-answer').or(page.getByTestId('coach-error'))).toBeVisible({
      timeout: 15_000,
    })
    expect(seen.length).toBeGreaterThan(0)
    const body = JSON.stringify(seen[0]!.body)
    expect(body).not.toContain('apex_data')
    expect(body).toContain('How should I warm up for heavy singles?')
    expect((seen[0]!.body.tools as unknown[] | undefined) ?? []).toHaveLength(0)
  })

  test('a failed AI request offers the on-device summary; nothing is retried elsewhere', async ({
    page,
    context,
  }) => {
    await context.route(`${API}/**`, (r) =>
      r.request().method() === 'OPTIONS'
        ? r.fulfill({ status: 204, headers: CORS })
        : r.abort('failed'),
    )
    await loadDemo(page)
    await connectDirect(page, true)
    await openCoach(page)
    await page
      .getByTestId('starter-intents')
      .getByRole('button', { name: 'Where am I on my goals?' })
      .click()
    await page
      .getByRole('dialog', { name: 'Before APEX asks the AI' })
      .getByRole('button', { name: 'Ask' })
      .click()
    const err = page.getByTestId('coach-error')
    await expect(err).toContainText('Couldn’t reach the AI service.', { timeout: 20_000 })
    await err.getByRole('button', { name: 'Show on-device summary' }).click()
    await expect(page.getByTestId('answer-source')).toContainText('On-device summary')
  })

  test('a double tap asks once, and pays once', async ({ page, context }) => {
    const seen = await scriptedProvider(context)
    await loadDemo(page)
    await connectDirect(page, true)
    await openCoach(page)
    const goals = page.getByTestId('starter-intents').getByRole('button', { name: 'Where am I on my goals?' })
    await goals.click()
    await page.getByRole('dialog', { name: 'Before APEX asks the AI' }).getByRole('button', { name: 'Ask' }).click()
    await expect(page.getByTestId('coach-answer')).toBeVisible({ timeout: 15_000 })
    expect(seen).toHaveLength(2)
    // From now on a tap asks straight away.
    await openCoach(page)
    await goals.dblclick()
    await expect(page.getByTestId('coach-answer')).toBeVisible({ timeout: 15_000 })
    expect(seen).toHaveLength(4)
    await openCoach(page)
    await expect(page.getByRole('main').getByRole('button', { name: /^Where am I on my goals\?\s*\w+ \d+/ })).toHaveCount(2)
  })

  test('memory is athlete-controlled; conversations can be deleted; review hand-off never sends by itself', async ({
    page,
  }) => {
    const all: string[] = []
    page.on('request', (r) => all.push(r.url()))
    await loadDemo(page)
    await page.goto('/coach')
    const mem = page.getByTestId('memory-card')
    await mem
      .getByRole('textbox', { name: 'Something to remember' })
      .fill('No training on Saturdays')
    await mem.getByRole('button', { name: 'Remember' }).click()
    await expect(mem).toContainText('No training on Saturdays')
    await mem.getByRole('button', { name: /Delete “No training on Saturdays”/ }).click()
    await expect(mem).toContainText('Nothing remembered yet.')

    await page
      .getByTestId('starter-intents')
      .getByRole('button', { name: 'Review my last workout' })
      .click()
    await expect(page.getByTestId('coach-answer')).toBeVisible()
    await page.getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).last().click()
    await expect(page.getByRole('heading', { name: 'Coach', level: 1 })).toBeVisible()

    await page.goto('/train/history')
    await page
      .getByRole('button', { name: /min · \d+ sets/ })
      .first()
      .click()
    // Stage 13: the review runs in place on this screen (on device without AI).
    await page.getByRole('button', { name: 'Review with the coach' }).click()
    const panel = page.getByRole('dialog', { name: 'Ask APEX' })
    await expect(panel.getByTestId('coach-answer')).toBeVisible()
    await expect(panel.getByTestId('answer-source')).toContainText('On-device summary')
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Review with the coach' })).toBeVisible()
    const origin = new URL(page.url()).origin
    expect(all.filter((u) => new URL(u).origin !== origin)).toEqual([])
  })

  test('“Review everything” needs no question and summarizes across areas (on device without AI)', async ({
    page,
  }) => {
    await loadDemo(page)
    await page.goto('/progress')
    const first = await page.getByTestId('limiter').getByRole('heading').first().innerText()
    await page.goto('/coach')
    const review = page.getByTestId('starter-intents').getByRole('button').first()
    await expect(review).toHaveText('Review everything')
    await review.click()
    const answer = page.getByTestId('coach-answer')
    // The coach and Progress name the same thing first.
    await expect(answer.getByTestId('answer-headline')).toHaveText(`${first}.`)
    await expect(answer.getByTestId('answer-source')).toContainText('On-device summary')
    await expect(answer.getByTestId('evidence-chip').first()).toBeVisible()
  })

  test('coach screens have no axe violations', async ({ page }) => {
    await loadDemo(page)
    await page.goto('/coach')
    await expect(page.getByTestId('starter-intents')).toBeVisible()
    let r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
    await page
      .getByTestId('starter-intents')
      .getByRole('button', { name: 'Where am I on my goals?' })
      .click()
    await expect(page.getByTestId('coach-answer')).toBeVisible()
    r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })
})
