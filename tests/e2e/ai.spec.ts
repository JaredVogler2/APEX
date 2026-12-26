import { readFileSync } from 'node:fs'
import { expect, test, type BrowserContext, type Page, type Route } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectAccessible, expectNoHorizontalOverflow, onboardSkipping } from './helpers'

// Built at runtime: no key-shaped literal exists in the repository (secret scan).
const KEY = ['sk', 'ant', 'api03', `${'E2E'.repeat(14)}Zz9`].join('-')
const PERSONAL_KEY = ['sk', 'ant', 'usr', `${'PersonalTest'.repeat(4)}Zz9`].join('-')
const WORKSPACE_ID = 'wrkspc_01ApexTestWorkspaceId'
const API = 'https://api.anthropic.com'
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, content-type, accept, anthropic-version, anthropic-beta, anthropic-dangerous-direct-browser-access, anthropic-workspace-id',
}

function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

function okStream(text = 'OK'): string {
  return [
    sse('message_start', {
      type: 'message_start',
      message: {
        id: 'msg_e2e',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 31, output_tokens: 1 },
      },
    }),
    sse('content_block_start', {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' },
    }),
    sse('content_block_delta', {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text },
    }),
    sse('content_block_stop', { type: 'content_block_stop', index: 0 }),
    sse('message_delta', {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 2 },
    }),
    sse('message_stop', { type: 'message_stop' }),
  ].join('')
}

interface Seen {
  url: string
  method: string
  headers: Record<string, string>
  body: string | null
}

/** Intercepts every request to the Anthropic API origin; nothing reaches the real service. */
async function interceptAnthropic(
  context: BrowserContext,
  respond: (route: Route, path: string) => Promise<void> = async (route, path) => {
    if (path.startsWith('/v1/messages'))
      await route.fulfill({
        status: 200,
        headers: { ...CORS, 'content-type': 'text/event-stream' },
        body: okStream(),
      })
    else await route.fulfill({ status: 404, headers: CORS, body: '{}' })
  },
): Promise<Seen[]> {
  const seen: Seen[] = []
  await context.route(`${API}/**`, async (route) => {
    const req = route.request()
    seen.push({
      url: req.url(),
      method: req.method(),
      headers: await req.allHeaders(),
      body: req.postData(),
    })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    await respond(route, new URL(req.url()).pathname)
  })
  return seen
}

/** Records every request the page makes (all origins). */
function recordRequests(page: Page): Seen[] {
  const all: Seen[] = []
  page.on('request', (req) => {
    all.push({ url: req.url(), method: req.method(), headers: req.headers(), body: req.postData() })
  })
  return all
}

async function loadDemo(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Explore with demo data' }).click()
  await page.getByRole('button', { name: 'Load example data' }).click()
  await expect(page.getByRole('heading', { name: "Today's training", level: 1 })).toBeVisible({
    timeout: 30_000,
  })
}

async function enableDirect(page: Page) {
  await page.goto('/settings/ai')
  await page.getByRole('switch', { name: 'Use an AI coach' }).click()
  await page.getByRole('radio', { name: /Direct to Anthropic/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Direct connection risks' })
  await expect(sheet.getByRole('button', { name: 'Use direct connection' })).toBeDisabled()
  await sheet.getByText('I understand and accept these risks').click()
  await sheet.getByRole('button', { name: 'Use direct connection' }).click()
  await expect(page.getByRole('radio', { name: /Direct to Anthropic/ })).toHaveAttribute(
    'aria-checked',
    'true',
  )
}

async function enterKey(page: Page, opts: { key?: string; passphrase?: string } = {}) {
  await page.getByLabel('Anthropic API key').fill(opts.key ?? KEY)
  if (opts.passphrase) {
    await page.getByRole('radio', { name: 'Save encrypted' }).click()
    await page.getByLabel('Passphrase', { exact: true }).fill(opts.passphrase)
    await page.getByLabel('Repeat passphrase').fill(opts.passphrase)
    await page.getByRole('button', { name: 'Encrypt and save' }).click()
  } else {
    await page.getByRole('button', { name: 'Use for this session' }).click()
  }
  await expect(page.getByTestId('ai-status')).toContainText('Ready')
}

/** Everything the app can persist in the browser: the full text plus rows per IndexedDB store. */
async function dumpBrowserStorage(
  page: Page,
): Promise<{ text: string; stores: Record<string, unknown[]> }> {
  return page.evaluate(async () => {
    const out: string[] = []
    const stores: Record<string, unknown[]> = {}
    for (const s of [localStorage, sessionStorage])
      for (let i = 0; i < s.length; i++) {
        const k = s.key(i)!
        out.push(k, s.getItem(k) ?? '')
      }
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(info.name!)
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      for (const store of Array.from(db.objectStoreNames)) {
        const rows = await new Promise<unknown[]>((res, rej) => {
          const r = db.transaction(store).objectStore(store).getAll()
          r.onsuccess = () => res(r.result)
          r.onerror = () => rej(r.error)
        })
        stores[`${info.name}/${store}`] = rows
        out.push(`${info.name}/${store}`, JSON.stringify(rows))
      }
      db.close()
    }
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const req of await cache.keys()) {
        out.push(req.url)
        const res = await cache.match(req)
        if (res) out.push(await res.text())
      }
    }
    return { text: out.join('\n'), stores }
  })
}

test.describe('AI transport', () => {
  test('off by default; APEX makes no AI requests and needs no key', async ({ page }) => {
    const all = recordRequests(page)
    await onboardSkipping(page)
    await page.goto('/settings')
    await page.getByRole('button', { name: /AI coach/ }).click()
    await expect(page.getByRole('switch', { name: 'Use an AI coach' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    await expect(page.getByText('Trust boundary')).toBeVisible()
    await page.getByRole('switch', { name: 'Use an AI coach' }).click()
    await expect(page.getByTestId('ai-status')).toContainText('Needs an allowed address')
    await expect(page.getByRole('radio', { name: /Your gateway \(recommended\)/ })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    const origin = new URL(page.url()).origin
    expect(all.filter((r) => new URL(r.url).origin !== origin)).toEqual([])
    await expectNoHorizontalOverflow(page, '/settings/ai')
  })

  test('direct mode: a personal key and workspace go only to Anthropic after explicit acknowledgement', async ({
    page,
    context,
  }) => {
    const seen = await interceptAnthropic(context)
    const all = recordRequests(page)
    const consoleText: string[] = []
    page.on('console', (m) => consoleText.push(m.text()))
    await loadDemo(page)
    await enableDirect(page)
    await page.getByText('Workspace settings (optional)', { exact: true }).click()
    const workspace = page.getByLabel('Anthropic workspace ID (optional)', { exact: true })
    const saveWorkspace = page.getByRole('button', { name: 'Save workspace', exact: true })
    await workspace.fill(PERSONAL_KEY)
    await expect(saveWorkspace).toBeDisabled()
    await workspace.fill(WORKSPACE_ID)
    await expect(saveWorkspace).toBeEnabled()
    await saveWorkspace.click()
    await expect(saveWorkspace).toBeDisabled()
    await enterKey(page, { key: PERSONAL_KEY })
    await expect(page.getByTestId('vault-status')).toContainText('In memory only')
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(page.getByTestId('ai-test-result')).toContainText('Connected · claude-opus-5-5')

    const posts = seen.filter((r) => r.method === 'POST')
    expect(posts).toHaveLength(1)
    const req = posts[0]!
    expect(req.url).toBe(`${API}/v1/messages`)
    expect(req.headers['authorization']).toBe(`Bearer ${PERSONAL_KEY}`)
    expect(req.headers['anthropic-workspace-id']).toBe(WORKSPACE_ID)
    expect(req.headers['anthropic-dangerous-direct-browser-access']).toBe('true')
    expect(Object.keys(req.headers).filter((h) => h.startsWith('x-stainless'))).toEqual([])
    const body = JSON.parse(req.body ?? '{}') as {
      max_tokens: number
      messages: { content: string }[]
    }
    expect(body.max_tokens).toBe(64)
    expect(body.messages).toEqual([{ role: 'user', content: 'Reply with the single word OK.' }])
    expect(req.body).not.toContain('<apex_data')

    // The static host (stand-in for Vercel) only ever served files: no key, no data, no posts.
    const origin = new URL(page.url()).origin
    const toHost = all.filter((r) => new URL(r.url).origin === origin)
    expect(toHost.length).toBeGreaterThan(0)
    for (const r of toHost) {
      expect(r.method).toBe('GET')
      expect(JSON.stringify(r)).not.toContain(PERSONAL_KEY)
      expect(r.headers['anthropic-workspace-id']).toBeUndefined()
      expect(r.headers['authorization']).toBeUndefined()
    }
    // Only two origins were contacted: the static host and the provider.
    expect([...new Set(all.map((r) => new URL(r.url).origin))].sort()).toEqual([API, origin].sort())
    expect(consoleText.join('\n')).not.toContain(PERSONAL_KEY)

    // Memory-only: gone after a reload.
    await page.reload()
    await expect(page.getByTestId('ai-status')).toContainText('Needs a credential')
    await expect(page.getByTestId('vault-status')).toContainText('No credential')
    await expect(page.getByLabel('Anthropic workspace ID (optional)', { exact: true })).toHaveValue(
      WORKSPACE_ID,
    )
  })

  test('encrypted vault: survives reload locked, unlocks only with the passphrase; the key is never stored or exported in plaintext', async ({
    page,
    context,
  }) => {
    await interceptAnthropic(context)
    await onboardSkipping(page)
    await enableDirect(page)
    await enterKey(page, { passphrase: 'correct horse battery staple' })
    await expect(page.getByTestId('vault-status')).toContainText('Saved encrypted · unlocked')

    const stored = await dumpBrowserStorage(page)
    const vaultRows = stored.stores['apex-ai/vault'] ?? []
    expect(vaultRows).toHaveLength(1)
    expect(JSON.stringify(vaultRows)).toContain('"name":"AES-GCM"')
    // Searched across localStorage, sessionStorage, every IndexedDB store and the offline cache.
    expect(stored.text).not.toContain(KEY)
    expect(stored.text).not.toContain(KEY.slice(14, 40))
    expect(stored.text).not.toContain('correct horse battery staple')
    expect(stored.text).not.toContain(API + '/v1')

    await page.goto('/settings/data')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export all data (JSON)' }).click()
    const exported = readFileSync((await (await download).path())!, 'utf8')
    expect(exported).not.toContain(KEY)
    expect(exported).not.toContain('apex-ai')

    await page.goto('/settings/ai')
    await expect(page.getByTestId('vault-status')).toContainText('Saved encrypted · locked')
    await expect(page.getByTestId('ai-status')).toContainText('Locked')
    await page.getByLabel('Passphrase', { exact: true }).fill('not the passphrase')
    await page.getByRole('button', { name: 'Unlock' }).click()
    await expect(page.getByText('Wrong passphrase.')).toBeVisible()
    await page.getByLabel('Passphrase', { exact: true }).fill('correct horse battery staple')
    await page.getByRole('button', { name: 'Unlock' }).click()
    await expect(page.getByTestId('ai-status')).toContainText('Ready')
    await page.getByRole('button', { name: 'Lock now' }).click()
    await expect(page.getByTestId('ai-status')).toContainText('Locked')

    await page.getByRole('button', { name: 'Forget credential' }).click()
    await page.getByRole('button', { name: 'Forget it' }).click()
    await expect(page.getByTestId('vault-status')).toContainText('No credential')
    expect((await dumpBrowserStorage(page)).stores['apex-ai/vault']).toEqual([])
  })

  test('a failed (CORS/network) request is reported and never retried through another server', async ({
    page,
    context,
  }) => {
    const seen = await interceptAnthropic(context, (route) => route.abort('failed'))
    const all = recordRequests(page)
    await onboardSkipping(page)
    await enableDirect(page)
    await enterKey(page)
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: 'Couldn’t reach the AI service.' }),
    ).toBeVisible({ timeout: 15_000 })
    expect(seen.filter((r) => r.method === 'POST').length).toBeLessThanOrEqual(2)
    const origin = new URL(page.url()).origin
    const elsewhere = all.filter((r) => ![origin, API].includes(new URL(r.url).origin))
    expect(elsewhere).toEqual([])
    expect(all.filter((r) => new URL(r.url).origin === origin && r.method !== 'GET')).toEqual([])
  })

  test('a malformed provider stream is reported, not trusted', async ({ page, context }) => {
    const seen = await interceptAnthropic(context, async (route) => {
      await route.fulfill({
        status: 200,
        headers: { ...CORS, 'content-type': 'text/event-stream' },
        body: 'event: message_start\ndata: {"type":"message_start","message":{oops\n\n',
      })
    })
    await onboardSkipping(page)
    await enableDirect(page)
    await enterKey(page)
    await page.getByRole('button', { name: 'Test connection' }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: /expected format|went wrong/ }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('ai-test-result')).toHaveCount(0)
    const request = seen.find((r) => r.method === 'POST')
    expect(request?.headers['authorization']).toBe(`Bearer ${KEY}`)
    expect(request?.headers['anthropic-workspace-id']).toBeUndefined()
  })

  test('a gateway this deployment does not allow is refused with redeploy instructions; nothing is sent', async ({
    page,
  }) => {
    const all = recordRequests(page)
    await onboardSkipping(page)
    await page.goto('/settings/ai')
    await page.getByRole('switch', { name: 'Use an AI coach' }).click()
    await page.getByLabel('Gateway address').fill('https://gateway.example.test/apex')
    await expect(
      page.getByText('doesn’t allow connections to https://gateway.example.test'),
    ).toBeVisible()
    await expect(page.getByText(/deploy\/csp\.json/).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save address' })).toBeDisabled()
    await page.getByLabel('Gateway address').fill('https://api.openai.com/v1')
    await expect(page.getByText(/OpenAI secret keys must not be used in a browser/)).toBeVisible()
    await page.getByRole('radio', { name: /Model on this computer/ }).click()
    await expect(page.getByText(/allows no local addresses yet/)).toBeVisible()
    expect(all.filter((r) => /example\.test|openai\.com|localhost:11434/.test(r.url))).toEqual([])
  })

  test('data sharing: everything off by default; the preview reads the coach’s own tools, only as far as allowed', async ({
    page,
  }) => {
    await loadDemo(page)
    await page.goto('/settings/ai')
    await page.getByRole('switch', { name: 'Use an AI coach' }).click()
    await page.getByRole('button', { name: 'Preview what would be shared' }).click()
    await expect(page.getByTestId('share-preview-empty')).toBeVisible()
    await page.getByRole('button', { name: 'Done' }).click()
    await page.getByRole('switch', { name: 'Training log and plan' }).click()
    await expect(page.getByRole('switch', { name: 'Training log and plan' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await expect(page.getByRole('switch', { name: 'Photos & video' })).toBeDisabled()
    await page.getByRole('button', { name: 'Preview what would be shared' }).click()
    const preview = page.getByTestId('share-preview')
    await expect(preview).toContainText('<apex_data category="training"')
    await expect(preview).toContainText('made-up example training')
    const sheet = page.getByRole('dialog', { name: 'What would be shared' })
    const part = (title: string) => sheet.getByTestId('share-part').filter({ hasText: title })
    await part('Your goals').getByText('Your goals').click()
    await expect(part('Your goals')).toContainText('<apex_data category="training" title="Goal status">')
    await expect(part('Your goals')).toContainText('1,000 lb total')
    await expect(part('Pain, stiffness and limits')).toHaveCount(0)
    await expect(sheet).not.toContainText('category="recovery"')
    await expect(sheet).not.toContainText('category="notes"')
    await expectAccessible(page)
    await expectNoHorizontalOverflow(page, 'sharing preview')

    // Switched on, recovery data is part of it.
    await page.getByRole('button', { name: 'Done' }).click()
    await page.getByRole('switch', { name: 'Recovery & symptoms' }).click()
    await expect(page.getByRole('switch', { name: 'Recovery & symptoms' })).toHaveAttribute('aria-checked', 'true')
    await page.getByRole('button', { name: 'Preview what would be shared' }).click()
    await part('Pain, stiffness and limits').getByText('Pain, stiffness and limits').click()
    await expect(part('Pain, stiffness and limits')).toContainText('<apex_data category="recovery" title="Recovery">')
  })

  test('AI settings have no axe violations', async ({ page }) => {
    await onboardSkipping(page)
    await page.goto('/settings/ai')
    await page.getByRole('switch', { name: 'Use an AI coach' }).click()
    await expect(page.getByRole('heading', { name: 'Spending limits' })).toBeVisible()
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze()
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([])
  })
})
