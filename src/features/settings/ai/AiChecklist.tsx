import { formatUsd } from '../../../ai/budget'
import { modelSummary, type Readiness } from '../../../ai/readiness'
import type { AiConfig } from '../../../ai/store'
import { Icon } from '../../../ui/Icon'
import { Card } from '../../../ui/primitives'
import { cx } from '../../../ui/cx'

interface Step {
  id: string
  title: string
  status: string
  done: boolean
  optional?: boolean
}

/** Where each step's controls live on this page. */
export const AI_SECTION_IDS = {
  connection: 'ai-connection',
  credential: 'ai-credential',
  model: 'ai-model',
  test: 'ai-test',
  sharing: 'ai-sharing',
  budget: 'ai-budget',
} as const

function goTo(id: string): void {
  const el = document.getElementById(id)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  el.focus({ preventScroll: true })
}

/**
 * Guided setup: the steps to a working connection, in page order, each showing its real state.
 * Tapping a step scrolls to its controls. Nothing here sends anything.
 */
export function AiChecklist({ config, status }: { config: AiConfig; status: Readiness }) {
  const reason = status.ready ? null : status.reason
  const addressOk = reason !== 'address'
  const ackOk = config.mode !== 'direct' || config.directAcknowledgedAt !== null
  const credentialOk =
    addressOk && reason !== 'credential' && reason !== 'locked' && reason !== 'mismatch'
  const tested =
    !!config.lastTest?.ok &&
    config.lastTest.origin === status.origin &&
    config.lastTest.model === config.model
  const shared = Object.entries(config.consent).filter(([, v]) => v).length
  const steps: Step[] = [
    {
      id: AI_SECTION_IDS.connection,
      title: 'Choose a connection',
      done: addressOk && ackOk,
      status: !addressOk
        ? 'Needs an allowed address.'
        : !ackOk
          ? 'Accept the direct-connection risks.'
          : (status.origin ?? 'Set'),
    },
    {
      id: AI_SECTION_IDS.credential,
      title: config.mode === 'loopback' ? 'Token (if your server needs one)' : 'Add a credential',
      done: credentialOk,
      optional: config.mode === 'loopback',
      status:
        reason === 'locked'
          ? 'Locked — unlock with your passphrase.'
          : reason === 'mismatch'
            ? 'Saved for another address.'
            : reason === 'credential'
              ? 'Not added yet.'
              : credentialOk
                ? 'Ready'
                : 'After the connection.',
    },
    {
      id: AI_SECTION_IDS.model,
      title: 'Pick a model',
      done: reason !== 'pricing',
      status:
        reason === 'pricing' ? 'Enter its prices so limits can be enforced.' : modelSummary(config),
    },
    {
      id: AI_SECTION_IDS.test,
      title: 'Test the connection',
      done: tested,
      status: tested
        ? 'Worked'
        : config.lastTest && !config.lastTest.ok
          ? 'Last test failed — see the message.'
          : 'A tiny request with no training data.',
    },
    {
      id: AI_SECTION_IDS.sharing,
      title: 'Choose what to share',
      done: shared > 0,
      optional: true,
      status: shared
        ? `${shared} ${shared === 1 ? 'category' : 'categories'} allowed`
        : 'Nothing yet — only your questions are sent.',
    },
    {
      id: AI_SECTION_IDS.budget,
      title: 'Spending limits',
      done: true,
      status: `${formatUsd(config.limits.perMonthUsd)} a month · ${formatUsd(config.limits.perCallUsd)} per request`,
    },
  ]
  const remaining = steps.filter((s) => !s.done && !s.optional).length
  return (
    <Card className="space-y-1" data-testid="ai-checklist">
      <p className="text-[15px] font-semibold">
        {status.ready
          ? 'Ready to use'
          : `Setup · ${remaining} ${remaining === 1 ? 'step' : 'steps'} left`}
      </p>
      <ol className="divide-y divide-line">
        {steps.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => goTo(s.id)}
              // A short name for screen readers; the status is the description.
              aria-label={`${s.title}${s.optional ? ' (optional)' : ''}, ${s.done ? 'complete' : 'not complete'}`}
              aria-describedby={`${s.id}-status`}
              className="flex min-h-12 w-full items-center gap-3 py-2 text-left"
            >
              <span
                className={cx(
                  'flex size-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold',
                  s.done ? 'bg-good-soft text-good' : 'bg-surface-2 text-text-2',
                )}
                aria-hidden
              >
                {s.done ? <Icon name="check" size={15} strokeWidth={3} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">
                  {s.title}
                  {s.optional ? <span className="font-normal text-text-3"> · optional</span> : null}
                </span>
                <span id={`${s.id}-status`} className="block truncate text-[13px] text-text-2">
                  {s.status}
                </span>
              </span>
              <Icon name="chevronRight" size={16} className="shrink-0 text-text-3" />
            </button>
          </li>
        ))}
      </ol>
    </Card>
  )
}
