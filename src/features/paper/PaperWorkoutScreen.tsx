import { useRef, useState, type FormEvent } from 'react'
import { useDb, useProfile } from '../../app/db-context'
import { back, navigate } from '../../app/router'
import { useCatalog, useEquipment } from '../../app/useCatalog'
import { toRepoError } from '../../data/errors'
import { importPaperWorkout } from '../../data/repositories/paperWorkout'
import { standardFor } from '../../data/repositories/profile'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import {
  Banner,
  Card,
  PageHeader,
  SectionTitle,
  Select,
  TextArea,
  TextInput,
} from '../../ui/primitives'
import { ConfirmSheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { BackButton } from '../settings/SettingsPage'
import { draftRow, resolveRows, toSet, type Row } from './draft'
import { readPhoto, type Photo } from './photo'
import { LogGuide } from './LogGuide'
import { PhotoView } from './PhotoView'
import { SetRow } from './SetRow'

export default function PaperWorkoutScreen() {
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const camera = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  async function choose(input: HTMLInputElement) {
    const file = input.files?.[0]
    input.value = ''
    if (!file || reading) return
    setError('')
    if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.size > 25 * 1024 * 1024) {
      setError('Choose a photo up to 25 MB. JPEG, PNG and WebP work best.')
      return
    }
    setReading(true)
    try {
      setPhoto(await readPhoto(file))
      window.scrollTo(0, 0)
    } catch {
      setError('Could not read this photo. Try saving it as a JPEG or taking another picture.')
    } finally {
      setReading(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl px-4 pb-10">
      {photo ? (
        <Review
          photo={photo}
          discard={() => {
            setPhoto(null)
            window.scrollTo(0, 0)
          }}
        />
      ) : (
        <>
          <PageHeader
            title="Paper workout"
            back={<BackButton label="Train" onClick={() => back({ name: 'train' })} />}
          />
          <Card className="space-y-3">
            <div className="flex items-center gap-3">
              <span className="rounded-2xl bg-accent-soft p-3 text-accent-ink">
                <Icon name="scanLine" size={28} />
              </span>
              <h2 className="text-xl font-bold">Scan your workout log</h2>
            </div>
            <p className="text-[15px] text-text-2">
              Lay the page flat in good light. Fill the frame and keep all four black corners in
              view.
            </p>
            <input
              hidden
              ref={camera}
              aria-label="Take workout photo"
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void choose(e.currentTarget)}
            />
            <input
              hidden
              ref={picker}
              aria-label="Choose workout photo"
              type="file"
              accept="image/*"
              onChange={(e) => void choose(e.currentTarget)}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                block
                variant="primary"
                size="lg"
                icon="upload"
                loading={reading}
                onClick={() => picker.current?.click()}
              >
                {reading ? 'Reading photo…' : 'Choose photo'}
              </Button>
              <Button
                block
                size="lg"
                icon="camera"
                disabled={reading}
                onClick={() => camera.current?.click()}
              >
                Take photo
              </Button>
            </div>
            {error && (
              <Banner tone="bad" role="alert">
                {error}
              </Banner>
            )}
            <p className="text-sm text-text-2">
              Works offline. The photo stays on this device and is discarded after review.
              APEX saves the workout and optional weigh-in once you confirm them.
            </p>
          </Card>
          <SectionTitle>Before the gym</SectionTitle>
          <Card className="space-y-3">
            <h2 className="text-lg font-bold">Print a blank log</h2>
            <p className="text-[15px] text-text-2">
              Print a copy of page 1 for each workout. Keep the exercise codes on page 2 for
              reference.
            </p>
            <a
              href="/apex-workout.pdf"
              download="APEX-workout-log.pdf"
              className="flex min-h-14 items-center gap-3 rounded-2xl bg-accent-soft px-4 font-semibold text-accent-ink"
            >
              <Icon name="fileDown" /> Download workout log (PDF)
            </a>
            <ol className="list-decimal space-y-2 pl-5 text-[15px] text-text-2">
              <li>
                Use a dark pen. Write one digit per box and one set per line. The last load box is
                for tenths.
              </li>
              <li>
                Leave the code blank to repeat the exercise. Write 00 to choose an exercise during
                review.
              </li>
              <li>
                Check every reading and type any notes you want to keep. You can also enter sets
                from a regular notebook photo.
              </li>
            </ol>
            <LogGuide />
          </Card>
        </>
      )}
    </div>
  )
}

function Review({ photo, discard }: { photo: Photo; discard: () => void }) {
  const { ctx } = useDb()
  const profile = useProfile()
  const toast = useToast()
  const { exercises } = useCatalog()
  const { equipment } = useEquipment()
  const options = [...exercises].sort((a, b) => a.name.localeCompare(b.name))
  const { header, canvas } = photo
  const [unit, setUnit] = useState(header?.unit ?? profile?.unitSystem ?? '')
  const [rows, setRows] = useState<Row[]>(() =>
    photo.rows.length ? photo.rows.map((r, i) => draftRow(r, i > 0)) : [draftRow()],
  )
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const resolved = resolveRows(rows)
  const standards = profile?.liftStandards
  const showStandards = standards && resolved.some(({ ex }) => ex?.liftGroup)

  function replace(index: number, count: number, ...items: Row[]) {
    const next = rows.slice()
    next.splice(index, count, ...items)
    // An insertion or deletion must not silently change the following exercise.
    const after = index + items.length
    if (count !== items.length && next[after]?.exercise === 'repeat') {
      next[after] = { ...next[after], exercise: resolved[index + count]?.ex?.id ?? '' }
    }
    setRows(next)
    setError('')
    setConfirmed(false)
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !confirmed || (unit !== 'lb' && unit !== 'kg')) return
    const data = new FormData(event.currentTarget)
    const value = (name: string) => String(data.get(name) ?? '')
    setError('')
    setBusy(true)
    try {
      const sets = []
      for (const [i, { ex, row }] of resolved.entries()) {
        if (!ex) {
          setError('Choose an exercise for set ' + (i + 1) + '.')
          return
        }
        const standard =
          value('standards') && ex.liftGroup && standards
            ? standardFor(ex.liftGroup, standards)
            : null
        sets.push({ ...toSet(row, ex), standard })
      }
      const session = await importPaperWorkout(ctx(), {
        date: value('date'),
        time: value('time'),
        minutes: Number(value('minutes')),
        bodyWeight: value('bodyWeight') ? Number(value('bodyWeight')) : null,
        unit,
        title: value('title'),
        notes: value('notes'),
        sets,
      })
      toast({
        message: value('bodyWeight')
          ? 'Workout saved. Find your weight in Progress.'
          : 'Workout saved to History.',
        tone: 'good',
      })
      navigate({ name: 'session-review', id: session.id }, { replace: true })
    } catch (e) {
      setError(toRepoError(e).userMessage)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHeader
        title="Review workout"
        back={<BackButton label="Start over" onClick={() => setConfirmDiscard(true)} />}
      />
      <ConfirmSheet
        open={confirmDiscard}
        title="Discard this draft?"
        body="The photo and your edits will be cleared. Your saved workouts won’t change."
        confirmLabel="Discard draft"
        tone="danger"
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={discard}
      />
      <div className="mb-3 space-y-3">
        {photo.rows.length ? (
          <Banner
            title={
              photo.rows.length + (photo.rows.length === 1 ? ' set detected' : ' sets detected')
            }
          >
            Check for misread digits and missed rows. Tap the photo to enlarge it. Type the workout
            name and notes you want to keep.
          </Banner>
        ) : (
          <Banner tone="warn" title={header ? 'No filled sets found' : 'Couldn’t locate the log'}>
            Enter the workout from this photo below, or start over with a clearer picture of page 1.
          </Banner>
        )}
        <PhotoView canvas={canvas} />
        <LogGuide />
      </div>
      <form
        onSubmit={(e) => void save(e)}
        onChange={(e) => {
          if (e.target.getAttribute('name') !== 'confirm') {
            setConfirmed(false)
            setError('')
          }
        }}
      >
        <fieldset disabled={busy} className="min-w-0">
          <Card className="space-y-3 text-sm font-medium">
            <h2 className="text-base font-bold">Workout details</h2>
            {!!header?.uncertain.length && (
              <p className="text-warn">Check {header.uncertain.join(', ')} against the photo.</p>
            )}
            <label className="block">
              Workout name
              <TextInput
                name="title"
                className="mt-1"
                placeholder="Paper workout"
                maxLength={200}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 min-w-0 sm:col-span-1">
                Date
                <TextInput
                  className="mt-1 min-w-0"
                  required
                  type="date"
                  min="1970-01-01"
                  name="date"
                  defaultValue={header?.date}
                />
              </label>
              <label className="col-span-2 min-w-0 sm:col-span-1">
                Start time
                <TextInput
                  className="mt-1 min-w-0"
                  required
                  type="time"
                  name="time"
                  defaultValue={header?.time}
                />
              </label>
              <label>
                Minutes
                <TextInput
                  className="mt-1"
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={240}
                  required
                  name="minutes"
                  defaultValue={header?.minutes}
                />
              </label>
              <label>
                Units
                <Select
                  className="mt-1"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  required
                >
                  <option value="">Choose</option>
                  <option value="lb">lb</option>
                  <option value="kg">kg</option>
                </Select>
              </label>
            </div>
            <label className="block">
              Body weight{unit ? ' (' + unit + ')' : ''} · optional
              <TextInput
                className="mt-1"
                type="number"
                name="bodyWeight"
                step="any"
                inputMode="decimal"
                placeholder="Leave blank to skip"
                aria-describedby="weigh-in-info"
                defaultValue={header?.bodyWeight}
              />
            </label>
            <p className="text-sm text-text-2" id="weigh-in-info">
              APEX logs your weight at the workout start time or uses a matching weigh-in from
              that day. Manage it separately in Progress → Body weight.
            </p>
            <label className="block">
              Workout notes
              <TextArea className="mt-1" name="notes" maxLength={4000} placeholder="Optional" />
            </label>
          </Card>
          <SectionTitle>Sets ({rows.length})</SectionTitle>
          <div className="space-y-3">
            {resolved.map(({ row, ex }, i) => (
              <SetRow
                key={row.key}
                row={row}
                index={i + 1}
                ex={ex}
                previous={resolved[i - 1]?.ex}
                exercises={options}
                equipment={equipment ?? []}
                unit={unit}
                canvas={canvas}
                patch={(patch) => replace(i, 1, { ...row, ...patch })}
                remove={() => replace(i, 1)}
                insert={() => replace(i + 1, 0, draftRow(undefined, true))}
              />
            ))}
            <Button
              block
              icon="plus"
              onClick={() => replace(rows.length, 0, draftRow(undefined, !!rows.length))}
            >
              Add set
            </Button>
            {showStandards && (
              <label className="flex items-start gap-3 py-2 text-sm">
                <input type="checkbox" className="mt-0.5 size-5 shrink-0" name="standards" />
                Apply my usual lifting standards ({standards.gear}, {standards.benchPause} bench,{' '}
                {standards.squatDepth} squat depth, no deadlift straps).
              </label>
            )}
            <label className="flex items-center gap-3 py-3 font-semibold">
              <input
                type="checkbox"
                className="size-6 shrink-0"
                name="confirm"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                required
              />
              I checked the date, units, body weight and every set.
            </label>
            {error && (
              <Banner tone="bad" role="alert">
                {error}
              </Banner>
            )}
            <Button
              block
              variant="primary"
              size="lg"
              type="submit"
              loading={busy}
              disabled={!confirmed || !rows.length}
            >
              Save workout
            </Button>
          </div>
        </fieldset>
      </form>
    </>
  )
}
