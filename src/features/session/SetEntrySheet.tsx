import { useEffect, useId, useRef, useState } from 'react'
import { useSetting } from '../../app/db-context'
import { SETTINGS } from '../../data/settings'
import type { CatalogExercise } from '../../domain/catalog/types'
import { parseSetText, type ParsedSet } from '../../domain/input/parseSet'
import { Button } from '../../ui/Button'
import { Banner, TextInput } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'

const LB = 0.45359237

/** What the sheet hands back to the runner, in the session's unit. */
export interface EntryValues {
  load?: number | null
  reps?: number | null
  rir?: number | null
  side?: 'left' | 'right'
  setType?: 'warmup' | 'working' | 'top' | 'backoff' | 'amrap' | 'drop' | 'timed'
  holdSec?: number | null
}

type SpeechCtor = new () => {
  lang: string
  interimResults: boolean
  continuous: boolean
  maxAlternatives: number
  start(): void
  abort(): void
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
}

/** The browser's speech recognizer, if it has one (no polyfill, nothing downloaded). */
export function speechRecognizer(): SpeechCtor | null {
  const w = globalThis as unknown as {
    SpeechRecognition?: SpeechCtor
    webkitSpeechRecognition?: SpeechCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function toEntry(
  p: ParsedSet,
  ex: CatalogExercise,
  unit: 'lb' | 'kg',
  currentLoad: number | null,
): { values: EntryValues; notes: string[] } {
  const notes: string[] = []
  const v: EntryValues = {}
  const conv = (value: number, from: 'lb' | 'kg') =>
    from === unit ? value : Math.round((from === 'kg' ? value / LB : value * LB) * 10) / 10
  if (p.load?.kind === 'mass') {
    v.load = conv(p.load.value, p.load.unit)
    if (p.load.unit !== unit) notes.push(`${p.load.value} ${p.load.unit} = ${v.load} ${unit}.`)
  } else if (p.load?.kind === 'bodyweight') {
    v.load =
      ex.loadConvention === 'bodyweight-plus'
        ? p.load.added
          ? conv(p.load.added.value, p.load.added.unit)
          : 0
        : null
  } else if (p.load?.kind === 'same') v.load = currentLoad
  if (ex.tracking === 'time') {
    if (p.durationSec !== null) {
      v.holdSec = p.durationSec
      v.setType = 'timed'
    }
  } else if (p.reps !== null) v.reps = p.reps
  if (p.rir !== null) v.rir = p.rir
  else if (p.rpe !== null) {
    v.rir = Math.max(0, Math.min(5, Math.round(10 - p.rpe)))
    notes.push(`RPE ${p.rpe} saved as ${v.rir} in reserve.`)
  }
  if (p.side && ex.laterality === 'unilateral') v.side = p.side
  if (p.setType && ex.tracking !== 'time') v.setType = p.setType
  return { values: v, notes }
}

/**
 * Type (or, where the browser supports it, say) a set in plain words. The parse is shown as a
 * preview; nothing is logged until the athlete taps "Log this set". Never listens on its own.
 */
export function SetEntrySheet({
  open,
  onClose,
  exercise,
  exercises,
  unit,
  currentLoad,
  voice,
  onFill,
  onLog,
}: {
  open: boolean
  onClose: () => void
  exercise: CatalogExercise
  exercises: readonly CatalogExercise[]
  unit: 'lb' | 'kg'
  currentLoad: number | null
  voice: boolean
  onFill: (v: EntryValues) => void
  onLog: (v: EntryValues) => void
}) {
  const [text, setText] = useState('')
  const [listening, setListening] = useState(false)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const [consentAt, setConsentAt] = useSetting(SETTINGS.voiceConsentAt)
  const [askConsent, setAskConsent] = useState(false)
  const rec = useRef<ReturnType<typeof newRecognizer> | null>(null)
  const inputId = useId()
  const Recognizer = voice ? speechRecognizer() : null

  useEffect(() => {
    if (!open) {
      rec.current?.abort()
      setText('')
      setVoiceError(null)
      setAskConsent(false)
      setListening(false)
    }
  }, [open])

  function newRecognizer() {
    const r = new Recognizer!()
    r.lang = navigator.language || 'en-US'
    r.interimResults = false
    r.continuous = false
    r.maxAlternatives = 1
    return r
  }

  const listen = (consented = false) => {
    if (!Recognizer) return
    if (!consentAt && !consented) return setAskConsent(true)
    setVoiceError(null)
    const r = newRecognizer()
    rec.current = r
    r.onresult = (e) => setText(e.results[0]?.[0]?.transcript ?? '')
    r.onerror = (e) =>
      setVoiceError(
        e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'Microphone access was denied. You can allow it in the browser settings, or type instead.'
          : e.error === 'no-speech'
            ? 'Nothing heard. Try again or type.'
            : e.error === 'network'
              ? 'The speech service could not be reached. Type instead.'
              : 'Voice input stopped. Type instead.',
      )
    r.onend = () => setListening(false)
    setListening(true)
    r.start()
  }

  const parsed = text.trim() ? parseSetText(text, { unit, exercises, current: exercise }) : null
  const other =
    parsed?.exerciseId && parsed.exerciseId !== exercise.id
      ? exercises.find((e) => e.id === parsed.exerciseId)
      : null
  const entry = parsed ? toEntry(parsed, exercise, unit, currentLoad) : null
  const blocked = !parsed || !!other || parsed.issues.length > 0
  const v = entry?.values
  const rows: [string, string][] = v
    ? ([
        ['Exercise', exercise.name],
        v.load !== undefined
          ? ['Weight', v.load === null ? 'body weight' : `${v.load} ${unit}`]
          : null,
        v.reps !== undefined ? ['Reps', String(v.reps)] : null,
        v.holdSec !== undefined ? ['Hold', `${v.holdSec} s`] : null,
        v.rir !== undefined ? ['In reserve', String(v.rir)] : null,
        v.side ? ['Side', v.side] : null,
        v.setType && v.setType !== 'timed' ? ['Set type', v.setType] : null,
      ].filter(Boolean) as [string, string][])
    : []

  return (
    <Sheet open={open} onClose={onClose} title={Recognizer ? 'Type or say a set' : 'Type a set'}>
      <div className="space-y-3">
        <label htmlFor={inputId} className="sr-only">
          Describe the set
        </label>
        <div className="flex gap-2">
          <TextInput
            id={inputId}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="e.g. 245 for 5, one left"
            autoComplete="off"
            maxLength={200}
            data-testid="set-entry-input"
          />
          {Recognizer ? (
            <Button
              variant="secondary"
              icon="mic"
              loading={listening}
              onClick={() => listen()}
              aria-label="Say the set"
            >
              {listening ? 'Listening' : 'Say'}
            </Button>
          ) : null}
        </div>
        {voice && !Recognizer ? (
          <p className="text-[13px] text-text-2" data-testid="voice-unavailable">
            Voice input isn’t available in this browser — type instead.
          </p>
        ) : null}
        {askConsent ? (
          <Banner
            tone="info"
            title="Before using voice"
            action={
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    await setConsentAt(Date.now())
                    setAskConsent(false)
                    listen(true)
                  }}
                >
                  Use voice
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setAskConsent(false)}>
                  Not now
                </Button>
              </div>
            }
          >
            Your browser’s speech service turns speech into text — in some browsers (such as Chrome)
            the audio is sent to that company’s servers. APEX only receives the text, records
            nothing and listens once, only after you tap.
          </Banner>
        ) : null}
        {voiceError ? <Banner tone="warn">{voiceError}</Banner> : null}
        {parsed ? (
          <div
            className="space-y-2 rounded-2xl bg-surface-2 p-3"
            data-testid="set-entry-preview"
            aria-live="polite"
          >
            {other ? (
              <p className="text-[14px] font-semibold text-warn">
                That sounds like {other.name}. Switch to it in the workout first — this logs to{' '}
                {exercise.name}.
              </p>
            ) : null}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-[15px]">
              {rows.map(([k, val]) => (
                <div key={k} className="contents">
                  <dt className="text-text-2">{k}</dt>
                  <dd className="num font-semibold">{val}</dd>
                </div>
              ))}
            </dl>
            {parsed.issues.length ? (
              <ul className="list-disc pl-5 text-[14px] text-warn" data-testid="set-entry-issues">
                {parsed.issues.map((i) => (
                  <li key={i}>{i}</li>
                ))}
              </ul>
            ) : null}
            {[...parsed.assumptions, ...(entry?.notes ?? [])].length ? (
              <ul className="space-y-0.5 text-[13px] text-text-2">
                {[...parsed.assumptions, ...(entry?.notes ?? [])].map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : (
          <p className="text-[13px] text-text-2">
            Weight, reps and optionally effort, side or set type — for example “two twenty five for
            5, two left” or “warm up 135 for 8”.
          </p>
        )}
        <div className="grid gap-2">
          <Button
            variant="primary"
            size="lg"
            disabled={blocked}
            onClick={() => v && onLog(v)}
            data-testid="set-entry-log"
          >
            Log this set
          </Button>
          <Button variant="ghost" disabled={!parsed || !!other} onClick={() => v && onFill(v)}>
            Fill in, don’t log
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
