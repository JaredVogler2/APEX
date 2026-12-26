import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { startPlan } from '../../app/planActions'
import { Link } from '../../app/router'
import { useAttempt } from '../../app/useAttempt'
import { updateProfile } from '../../data/repositories/profile'
import { getActiveProgram } from '../../data/repositories/programs'
import type { Profile } from '../../data/records'
import { RepoError } from '../../data/errors'
import { SESSION_MINUTES, templateById } from '../../domain/planner/templates'
import { Icon } from '../../ui/Icon'
import { Card, Chip, Field, SectionTitle, Segmented, TextArea, Toggle } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { SettingsPage } from './SettingsPage'
import { HeightField } from '../body/HeightField'

export function SettingsProfile() {
  const profile = useProfile()
  const { db, ctx } = useDb()
  const toast = useToast()
  const attempt = useAttempt()
  const program = useLiveQuery(async () => (await getActiveProgram(db)) ?? null, [db])
  const [note, setNote] = useState<string | null>(null)
  // Height saves after a short pause in typing, so partial entries (6′ before 6′1″) aren't stored.
  const heightTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (heightTimer.current) clearTimeout(heightTimer.current)
  }, [])
  if (!profile)
    return (
      <SettingsPage title="Profile & standards">
        <p className="text-text-2">Finish setup first.</p>
      </SettingsPage>
    )
  const save = async (patch: Partial<Profile>) => {
    try {
      await updateProfile(ctx(), patch)
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save.', tone: 'bad' })
    }
  }
  const st = profile.liftStandards
  const plan = program ? templateById(program.templateId) : undefined
  const minutes = program?.minutesPerSession ?? profile.sessionMinutes
  // A weekly plan has its own minutes, so with one the change goes there: a tap must never be without effect.
  const setMinutes = (m: number) => {
    if (m === minutes) return
    void (program
      ? attempt(() => startPlan(ctx(), { templateId: program.templateId, minutesPerSession: m, changeNote: 'Changed by the athlete' }), `Workouts are ${m} minutes from now on.`, { tone: 'good' })
      : save({ sessionMinutes: m }))
  }
  return (
    <SettingsPage
      title="Profile & standards"
      subtitle="No name or personal identifiers are needed."
    >
      <SectionTitle>Units</SectionTitle>
      <Card>
        <Segmented
          label="Units"
          value={profile.unitSystem}
          onChange={(v) => void save({ unitSystem: v })}
          options={[
            { value: 'lb', label: 'Pounds (lb)' },
            { value: 'kg', label: 'Kilograms (kg)' },
          ]}
        />
        <p className="mt-2 text-[13px] text-text-2">
          Changing units only changes display. Records keep their exact original values.
        </p>
      </Card>
      <SectionTitle>Body (optional)</SectionTitle>
      <Card>
        <HeightField
          valueCm={profile.heightCm}
          system={profile.unitSystem === 'lb' ? 'imperial' : 'metric'}
          onChange={(cm) => {
            if (heightTimer.current) clearTimeout(heightTimer.current)
            if (cm === null || (profile.heightCm !== null && Math.abs(cm - profile.heightCm) <= 0.2)) return
            heightTimer.current = setTimeout(() => void save({ heightCm: Math.round(cm * 10) / 10 }), 600)
          }}
        />
        <p className="mt-2 text-[13px] text-text-2">Used for FFMI (fat-free mass index). Kept on this device.</p>
      </Card>
      <SectionTitle>Training</SectionTitle>
      <Card className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-[14px] font-semibold">Experience</legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['new', 'New'],
                ['novice', '< 1 year'],
                ['intermediate', '1–3 years'],
                ['advanced', '3+ years'],
                ['unknown', 'Not set'],
              ] as const
            ).map(([v, l]) => (
              <Chip
                key={v}
                selected={profile.experience === v}
                onClick={() => void save({ experience: v })}
              >
                {l}
              </Chip>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-[14px] font-semibold">Days you can train per week</legend>
          <div className="flex flex-wrap gap-2">
            {[2, 3, 4, 5, 6].map((d) => (
              <Chip
                key={d}
                selected={profile.trainingDaysPerWeek === d}
                onClick={() =>
                  void save({ trainingDaysPerWeek: profile.trainingDaysPerWeek === d ? null : d })
                }
                className="min-w-12"
              >
                {d}
              </Chip>
            ))}
          </div>
          <p className="mt-1.5 text-[13px] text-text-2">
            Used to suggest a weekly plan.{plan ? ` Yours has ${plan.days.length} days a week.` : ''}
          </p>
          {plan ? (
            <Link to={{ name: 'plan' }} className="flex min-h-11 items-center gap-1 text-[14px] font-semibold text-accent-ink">
              Change your weekly plan <Icon name="chevronRight" size={16} />
            </Link>
          ) : null}
        </fieldset>
        <fieldset disabled={program === undefined}>
          <legend className="mb-2 text-[14px] font-semibold">Usual workout length</legend>
          <div className="flex flex-wrap gap-2">
            {[...new Set([...SESSION_MINUTES, 90, Math.round(minutes)])].sort((a, b) => a - b).map((m) => (
              <Chip key={m} selected={Math.round(minutes) === m} onClick={() => setMinutes(m)}>
                {m} min
              </Chip>
            ))}
          </div>
          <p className="mt-1.5 text-[13px] text-text-2">
            Everything counts: warm-up, setup, rest, transitions and tendon work. For a single workout, pick another time on Home.
          </p>
        </fieldset>
      </Card>
      <SectionTitle>Lift standards</SectionTitle>
      <Card className="space-y-4">
        <Field label="Bench press">
          <Segmented
            label="Bench standard"
            value={st.benchPause}
            onChange={(v) => void save({ liftStandards: { ...st, benchPause: v } })}
            options={[
              { value: 'paused', label: 'Paused' },
              { value: 'touch-and-go', label: 'Touch-and-go' },
            ]}
          />
        </Field>
        <Field label="Squat depth">
          <Segmented
            label="Squat depth"
            value={st.squatDepth}
            onChange={(v) => void save({ liftStandards: { ...st, squatDepth: v } })}
            options={[
              { value: 'competition', label: 'Below parallel' },
              { value: 'parallel', label: 'Parallel' },
              { value: 'unspecified', label: 'Not tracked' },
            ]}
          />
        </Field>
        <Field label="Deadlift style">
          <Segmented
            label="Deadlift style"
            value={st.deadliftStyle}
            onChange={(v) => void save({ liftStandards: { ...st, deadliftStyle: v } })}
            options={[
              { value: 'conventional', label: 'Conventional' },
              { value: 'sumo', label: 'Sumo' },
              { value: 'either', label: 'Either' },
            ]}
          />
        </Field>
        <Field label="Supportive gear" hint="Raw allows a belt and knee sleeves.">
          <Segmented
            label="Gear"
            value={st.gear}
            onChange={(v) => void save({ liftStandards: { ...st, gear: v } })}
            options={[
              { value: 'raw', label: 'Raw' },
              { value: 'wraps', label: 'Knee wraps' },
              { value: 'equipped', label: 'Equipped' },
            ]}
          />
        </Field>
        <Toggle
          label="Strapped deadlifts count"
          description="Off by default: straps are not competition-legal."
          checked={st.deadliftStrapsAllowed}
          onChange={(v) => void save({ liftStandards: { ...st, deadliftStrapsAllowed: v } })}
        />
        <p className="text-[13px] text-text-2">
          Standards are saved on every set you log, so changing them later never relabels old lifts.
        </p>
      </Card>
      <SectionTitle>Reference category (optional)</SectionTitle>
      <Card>
        <Segmented
          label="Reference category"
          value={profile.dotsCategory ?? 'none'}
          onChange={(v) => void save({ dotsCategory: v === 'none' ? null : v })}
          options={[
            { value: 'none', label: 'Off' },
            { value: 'male', label: "Men's" },
            { value: 'female', label: "Women's" },
          ]}
        />
        <p className="mt-2 text-[13px] text-text-2">
          Chooses the published DOTS coefficients (totals across body weights), the FFMI reference
          points and whose meet results your lifts are compared with. Only used if you set it.
        </p>
      </Card>
      <SectionTitle>Limitations (optional)</SectionTitle>
      <Card>
        <Field
          label="Notes for planning"
          hint="Kept on this device. For formal limits, add a restriction instead."
          htmlFor="lim"
        >
          <TextArea
            id="lim"
            value={note ?? profile.limitationsNote ?? ''}
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => {
              if (note !== null) void save({ limitationsNote: note })
            }}
          />
        </Field>
      </Card>
    </SettingsPage>
  )
}
