/**
 * An AI's second opinion on the week. It gets the facts without APEX's answer (caseFile.ts) and picks
 * from what APEX has worked out: one finding, the explanation that fits best, one change. What it writes
 * is checked here before anyone reads it: a sentence with a number that isn't in the facts, without a
 * source, or with advice APEX never gives is left out and counted. The change itself is always APEX's
 * own, tried on the athlete's plan. Pure.
 */
import { z } from 'zod'
import type { WeeklyReview } from '../app/weeklyReview'
import type { LimiterAction } from '../domain/insights/limiters'
import type { MassUnit } from '../domain/units/mass'
import type { CoachAnswer } from './answer'
import type { CaseFile, Choice } from './caseFile'
import { describeAction } from './proposals'

const Claim = z.object({
  text: z.string().describe('One or two short sentences to the athlete.'),
  evidence: z.array(z.string()).describe('The ref values of the facts it rests on.'),
})
export type Claim = z.infer<typeof Claim>

export const SecondOpinionSchema = z.object({
  finding: z.string().nullable().describe('ref of the one finding to act on first, or null to change nothing now.'),
  explanation: z.string().nullable().describe('ref of the explanation of that finding that fits the facts best, or null.'),
  change: z.string().nullable().describe('ref of the change to make, one of those listed for that finding, or null.'),
  reasons: z.array(Claim).describe('The one to three facts that decide it, the strongest first.'),
  against: Claim.nullable().describe('The strongest fact that speaks against this answer, or null.'),
  runnerUp: z
    .object({ ref: z.string().describe('ref of a finding, or of another explanation.'), whyNot: z.string() })
    .nullable()
    .describe('What else could be behind it, and why it comes second.'),
  expect: z.string().describe('What the log should show in the next weeks if this answer is right.'),
  sure: z.enum(['low', 'medium', 'high']).describe('How sure you are.'),
  alsoNoticed: Claim.nullable().describe('Something in the facts that no finding mentions and that matters for a goal, or null.'),
  wouldHelp: z.array(z.string()).describe('Up to two things the athlete could log or tell APEX that would make the answer surer.'),
})
export type SecondOpinion = z.infer<typeof SecondOpinionSchema>

/** Every number in a text; "1,000" and "1000" are the same, "1RM" is a word. */
const numbersIn = (text: string): string[] => (text.replace(/\b1\s?RM\b/gi, '').replace(/(\d),(?=\d{3}\b)/g, '$1').match(/\d+(?:\.\d+)?/g) ?? []).map((n) => String(Number(n)))

/** Every number the facts contain. References have numbers of their own, which say nothing. */
export function numbersOf(facts: CaseFile): Set<string> {
  const out = new Set<string>()
  const walk = (v: unknown): void => {
    if (typeof v === 'string') for (const n of numbersIn(v)) out.add(n)
    else if (typeof v === 'number') out.add(String(v))
    else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') for (const [key, x] of Object.entries(v)) if (key !== 'ref') walk(x)
  }
  walk(facts)
  return out
}

/** Diagnoses, promises, max tests and training through pain are never passed on, whoever says it. */
const NEVER: readonly RegExp[] = [
  /\b(tend[io]n(itis|opathy|osis)|impingement|bursitis|arthritis|hernia\w*|sciatica|torn|tears?|ruptur\w*|sprain\w*|strain(ed|s)?|injur\w*|diagnos\w*|syndrome|disease)\b/i,
  /\b(guarantee\w*|definitely|for certain|without a doubt)\b/i,
  /\b(re-?test|test|try|attempt|go for|work up to)\s+(out\s+|for\s+)?(an?\s+|your\s+|the\s+)?(new\s+|true\s+|real\s+)*(max|1\s?rm|one[- ]rep max|pr)\b/i,
  /\b(through|despite|ignor\w+|push past)\s+(the\s+|any\s+|some\s+|your\s+)?(pain|soreness)\b/i,
]

/** What can be cited, and how a citation of an explanation or a change leads back to its finding. */
const factRef = (ref: string) => ref.replace(/^(?:cause|option):(.+)\.\d+$/, 'limiter:$1')

export interface CheckedOpinion {
  choice: Choice | null
  cause: Choice['causes'][number] | null
  action: LimiterAction | null
  reasons: Claim[]
  against: Claim | null
  runnerUp: { name: string; whyNot: string; evidence: string[] } | null
  expect: string | null
  sure: SecondOpinion['sure']
  alsoNoticed: Claim | null
  wouldHelp: string[]
  /** Sentences left out because they could not be checked, or say what APEX never says. */
  leftOut: number
}

export interface OpinionFacts {
  facts: CaseFile
  choices: readonly Choice[]
  /** References that lead to a record. */
  known: (ref: string) => boolean
}

/** Checks a reply against the facts. A string says what is wrong with it when nothing can be used. */
export function checkOpinion(reply: SecondOpinion, { facts, choices, known }: OpinionFacts): CheckedOpinion | string {
  const choice = reply.finding === null ? null : choices.find((c) => c.ref === factRef(reply.finding!))
  if (choice === undefined) return `"${reply.finding}" is not the ref of a finding.`
  const numbers = numbersOf(facts)
  let leftOut = 0
  const text = (t: string | undefined | null): string | null => {
    const said = t?.trim()
    if (!said) return null
    if (said.length <= 500 && numbersIn(said).every((n) => numbers.has(n)) && !NEVER.some((r) => r.test(said))) return said
    leftOut++
    return null
  }
  const claim = (c: Claim | null): Claim | null => {
    if (!c) return null
    const evidence = [...new Set(c.evidence.map(factRef).filter(known))].slice(0, 4)
    if (c.text.trim() && !evidence.length) {
      leftOut++
      return null
    }
    const said = text(c.text)
    return said ? { text: said, evidence } : null
  }
  const reasons = reply.reasons.slice(0, 3).flatMap((c) => claim(c) ?? [])
  if (!reasons.length) return 'None of its reasons could be checked. Each needs the ref of a fact, and numbers exactly as the data writes them.'

  const change = choice?.changes.find((c) => c.ref === reply.change)
  if (choice?.changes.length && !change) return `"${reply.change}" is not the ref of a change listed for ${choice.ref}.`
  const second = reply.runnerUp && [...choices.map((c) => ({ ref: c.ref, name: c.item.title })), ...choices.flatMap((c) => c.causes.map((x) => ({ ref: x.ref, name: x.what })))].find((x) => x.ref === reply.runnerUp!.ref)
  const whyNot = second && second.ref !== choice?.ref && second.ref !== reply.explanation ? text(reply.runnerUp?.whyNot) : null
  return {
    choice,
    cause: choice?.causes.find((c) => c.ref === reply.explanation) ?? null,
    action: change?.action ?? null,
    reasons,
    against: claim(reply.against),
    runnerUp: second && whyNot ? { name: second.name, whyNot, evidence: [factRef(second.ref)] } : null,
    expect: text(reply.expect),
    sure: reply.sure,
    alsoNoticed: claim(reply.alsoNoticed),
    wouldHelp: reply.wouldHelp.slice(0, 2).flatMap((t) => text(t) ?? []),
    leftOut,
  }
}

const SURE: Record<SecondOpinion['sure'], string> = { low: 'It isn’t very sure.', medium: 'It is fairly sure.', high: 'It is quite sure.' }
const lowerFirst = (t: string) => t[0]!.toLowerCase() + t.slice(1)
const stop = (t: string) => (/[.!?]$/.test(t) ? t : `${t}.`)

/** How the AI's choice compares with APEX's own. */
export type Agreement = 'same' | 'other-change' | 'other-finding' | 'waits' | 'acts'

export function agreement(o: Pick<CheckedOpinion, 'choice' | 'action'>, own: Pick<WeeklyReview, 'decision'>, unit: MassUnit): Agreement {
  const item = own.decision.kind === 'change' ? own.decision.item : null
  if (!item) return o.choice ? 'acts' : 'same'
  if (!o.choice) return 'waits'
  if (o.choice.item.key !== item.key) return 'other-finding'
  const name = (a: LimiterAction | null) => a && describeAction(a, unit).title
  return name(o.action) === name(item.action) ? 'same' : 'other-change'
}

/** The checked opinion next to APEX's own answer, for the athlete. */
export function composeOpinion(o: CheckedOpinion, own: Pick<WeeklyReview, 'decision' | 'title'>, unit: MassUnit): CoachAnswer {
  const { choice, action } = o
  const how = agreement(o, own, unit)
  const finding = choice && lowerFirst(choice.item.title)
  const headline: Record<Agreement, string> = {
    same: choice ? `Your AI agrees: ${finding}` : 'Your AI agrees: no new change for now',
    'other-change': 'Your AI sees the same problem, but would try something else',
    'other-finding': `Your AI would start somewhere else: ${finding}`,
    waits: 'Your AI would change nothing for now',
    acts: `Your AI would already act: ${finding}`,
  }
  const ownChange = own.decision.kind === 'change' && own.decision.item.action ? describeAction(own.decision.item.action, unit).title : null
  // By its name: the card below the answer says how, and what to look for.
  const change = action && describeAction(action, unit).title
  const about = choice ? [choice.ref] : []
  const points: CoachAnswer['points'] = [
    ...(o.cause ? [{ type: 'hypothesis' as const, text: `Most likely reason: ${stop(lowerFirst(o.cause.what))}`, evidence: about }] : []),
    ...o.reasons.map((r) => ({ type: 'observation' as const, text: r.text, evidence: r.evidence })),
    ...(o.against ? [{ type: 'uncertainty' as const, text: `What speaks against it: ${o.against.text}`, evidence: o.against.evidence }] : []),
    ...(o.runnerUp ? [{ type: 'uncertainty' as const, text: `It also weighed “${o.runnerUp.name}”. ${o.runnerUp.whyNot}`, evidence: o.runnerUp.evidence }] : []),
    ...(change ? [{ type: 'recommendation' as const, text: stop(change), evidence: about }] : []),
    ...(o.expect ? [{ type: 'hypothesis' as const, text: `What it expects: ${o.expect}`, evidence: about }] : []),
    ...(o.alsoNoticed ? [{ type: 'hypothesis' as const, text: `It also noticed: ${o.alsoNoticed.text}`, evidence: o.alsoNoticed.evidence }] : []),
  ]
  // Room for eight. The third reason is the first to go.
  const extra = points.length - 8
  if (extra > 0) points.splice((o.cause ? 1 : 0) + o.reasons.length - extra, extra)
  return {
    kind: 'evidence-report',
    headline: stop(headline[how]),
    summary: [
      'It read the same facts without seeing APEX’s answer.',
      SURE[o.sure],
      how === 'same' ? '' : `APEX’s own answer: ${stop(lowerFirst(own.title))}${ownChange ? ` Its change: ${stop(ownChange)}` : ''} The choice is yours.`,
      o.leftOut ? `APEX left out ${o.leftOut === 1 ? 'one thing it said, because that' : `${o.leftOut} things it said, because they`} couldn’t be checked against your log.` : '',
    ].filter(Boolean).join(' '),
    points: points.map((p) => ({ ...p, text: p.text.slice(0, 500) })),
    proposalIds: [],
    followUps: ['What would change this answer?', 'How will I see that it works?'],
    needs: o.wouldHelp.map((t) => t.slice(0, 200)),
  }
}
