/** A scripted stand-in for the AI provider: it answers inside the browser, so nothing is ever sent. */
import { expect, type BrowserContext, type Page } from '@playwright/test'

// Built at runtime: no key-shaped literal exists in the repository (secret scan).
export const KEY = ['sk', 'ant', 'api03', `${'COACH'.repeat(9)}Q7`].join('-')
export const API = 'https://api.anthropic.com'
export const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, content-type, accept, anthropic-version, anthropic-beta, anthropic-dangerous-direct-browser-access',
}

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
const start = (model = 'claude-opus-5-5') =>
  sse('message_start', {
    type: 'message_start',
    message: {
      id: 'msg_e2e',
      type: 'message',
      role: 'assistant',
      model,
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 900, output_tokens: 1 },
    },
  })
const end = (stop: string) =>
  sse('message_delta', {
    type: 'message_delta',
    delta: { stop_reason: stop, stop_sequence: null },
    usage: { output_tokens: 40 },
  }) + sse('message_stop', { type: 'message_stop' })

export function toolUse(name: string, input: unknown): string {
  return (
    start() +
    sse('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'tool_use', id: 'toolu_e2e_1', name, input: {} },
    }) +
    sse('content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) },
    }) +
    sse('content_block_stop', { type: 'content_block_stop', index: 0 }) +
    end('tool_use')
  )
}

export function textAnswer(json: unknown, model?: string): string {
  return (
    start(model) +
    sse('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    }) +
    sse('content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: JSON.stringify(json) },
    }) +
    sse('content_block_stop', { type: 'content_block_stop', index: 0 }) +
    end('end_turn')
  )
}

export interface Seen {
  url: string
  body: Record<string, unknown>
}

/** Replies to every request with what `reply` makes of its messages (as JSON text), and records what was asked. */
export async function provider(context: BrowserContext, reply: (messages: string) => string): Promise<Seen[]> {
  const seen: Seen[] = []
  await context.route(`${API}/**`, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const body = JSON.parse(req.postData() ?? '{}') as Record<string, unknown>
    seen.push({ url: req.url(), body })
    await route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'text/event-stream' }, body: reply(JSON.stringify(body.messages)) })
  })
  return seen
}

export async function connectDirect(page: Page, shareTraining: boolean) {
  await page.goto('/settings/ai')
  await page.getByRole('switch', { name: 'Use an AI coach' }).click()
  await page.getByRole('radio', { name: /Direct to Anthropic/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Direct connection risks' })
  await sheet.getByText('I understand and accept these risks').click()
  await sheet.getByRole('button', { name: 'Use direct connection' }).click()
  await page.getByLabel('Anthropic API key').fill(KEY)
  await page.getByRole('button', { name: 'Use for this session' }).click()
  await expect(page.getByTestId('ai-status')).toContainText('Ready')
  if (shareTraining) await page.getByRole('switch', { name: 'Training log and plan' }).click()
}

/** In-app navigation: a reload would (correctly) forget a memory-only credential. */
export async function openCoach(page: Page) {
  await page.getByRole('link', { name: 'Coach', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Coach', level: 1 })).toBeVisible()
}
