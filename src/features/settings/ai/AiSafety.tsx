import type { ReactNode } from 'react'
import { Icon, type IconName } from '../../../ui/Icon'
import { Card, SectionTitle } from '../../../ui/primitives'

function Row({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 shrink-0 text-text-2">
        <Icon name={icon} size={20} />
      </span>
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <div className="text-[14px] text-text-2">{children}</div>
      </div>
    </div>
  )
}

const TROUBLE: { q: string; a: string }[] = [
  {
    q: '“Couldn’t reach the AI service”',
    a: 'Check the address and your connection. A gateway must answer CORS preflight requests for this app’s origin and allow the Authorization, Content-Type, anthropic-version and anthropic-beta headers. APEX never retries through another server.',
  },
  {
    q: '“This deployment’s security policy doesn’t allow…”',
    a: 'The site’s Content-Security-Policy lists every address the app may contact. Add your gateway (or loopback address) to deploy/csp.json, run npm run headers:generate and redeploy. APEX never widens this list on its own.',
  },
  {
    q: '“The credential was rejected”',
    a: 'The key or token is wrong, expired or revoked. Replace it under Credential.',
  },
  {
    q: 'Rate limited or spending limit reached',
    a: 'Wait and retry for rate limits. For a provider spend limit, raise it in the provider console. APEX’s own limits are under Spending limits.',
  },
  {
    q: '“Model or endpoint not found”',
    a: 'Use “Check available models” to pick a model your credential can use, and check the gateway path.',
  },
  {
    q: 'A local model doesn’t connect',
    a: 'Start the server with this app’s origin allowed (for Ollama: OLLAMA_ORIGINS). Browsers may ask permission to reach devices on your network.',
  },
]

export function AiSafety() {
  return (
    <>
      <SectionTitle>Trust boundary</SectionTitle>
      <Card className="space-y-4">
        <Row icon="smartphoneNfc" title="This device">
          Your training data and AI settings stay here. Requests are built here, with only the
          categories you allow.
        </Row>
        <Row icon="server" title="Your connection">
          Your gateway, Anthropic (direct), or a model on this computer — the only place requests
          go. Its retention policy applies.
        </Row>
        <Row icon="cloudOff" title="The APEX website">
          Serves the app’s files only. It never receives your key, token, training data or
          questions, and there is no fallback through it.
        </Row>
      </Card>
      <SectionTitle>Honest limits</SectionTitle>
      <Card className="space-y-4">
        <Row icon="shieldExclamationPoint" title="While unlocked">
          A malicious browser extension, a cross-site scripting bug or a compromised deployment
          could use the credential. Encryption protects the saved copy, not the running app. Browser
          storage is not a safe.
        </Row>
        <Row icon="keyRound" title="Prefer a gateway">
          A gateway keeps provider keys off this device and can issue short-lived, revocable tokens
          limited to this app’s origin.
        </Row>
        <Row icon="stethoscope" title="Coaching, not medicine">
          AI suggestions are proposals you review. They never change your plan or records without
          your approval, and they are not medical advice.
        </Row>
      </Card>
      <SectionTitle>Troubleshooting</SectionTitle>
      <Card className="divide-y divide-[var(--line)] p-0">
        {TROUBLE.map((t) => (
          <details key={t.q} className="group px-4 py-3">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-semibold">
              {t.q}
              <Icon
                name="chevronDown"
                size={18}
                className="shrink-0 text-text-3 transition-transform group-open:rotate-180"
              />
            </summary>
            <p className="pb-1 text-[14px] text-text-2">{t.a}</p>
          </details>
        ))}
      </Card>
      <p className="mt-4 px-1 text-[13px] text-text-3">
        Gateway contract and setup: docs/AI_GATEWAY.md in the APEX repository. Unsupported: OpenAI
        keys in the browser, any proxy through the APEX website.
      </p>
    </>
  )
}
