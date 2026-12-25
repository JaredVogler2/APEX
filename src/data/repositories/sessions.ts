/**
 * Workout sessions: start, log/edit/undo sets, rest timer, substitutions, pause, end, correct and
 * delete. Every mutation is one transaction with an audit event; the in-progress workout is
 * persisted after every action so reloads and crashes lose nothing that was logged.
 */
import { getExercise } from '../../domain/catalog/catalog'
import type { CatalogExercise } from '../../domain/catalog/types'
import { swappedSets } from '../../domain/session/drafts'
import { refitWorkout, type RefitChange } from '../../domain/session/refit'
import { activeElapsedSec, nextOpenSlot, restLeft } from '../../domain/session/state'
import { localDateOf } from '../../domain/time/time'
import { adjustRest, startRest } from '../../domain/timing/restTimer'
import { enteredToKg, type EnteredMass } from '../../domain/units/mass'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { PlannedSet, SessionRecord, SetLog, SetStandard, Slot, SlotDraft } from '../records'
import { baseMeta, sourceFor, tx, validate, writeAudit, type RepoCtx } from '../repo'
import { SessionSchema, SetLogSchema, SlotSchema } from '../schema'

export type SessionKind = SessionRecord['kind']
export type SkipReason = NonNullable<Slot['skipReason']>
export type EndReason = NonNullable<SessionRecord['endReason']>

/** Also one the athlete has deleted since: a running workout, or one being repeated, may still hold it. */
async function resolveExercise(db: ApexDB, id: string): Promise<CatalogExercise | undefined> {
  return getExercise(id) ?? ((await db.exercises.get(id)) as unknown as CatalogExercise | undefined)
}

export async function getActiveSession(db: ApexDB): Promise<SessionRecord | undefined> {
  const list = await db.sessions.where('status').equals('in-progress').toArray()
  return list.filter((s) => s.deletedAt === null).sort((a, b) => b.startedAt - a.startedAt)[0]
}

export interface SessionBundle {
  session: SessionRecord
  slots: Slot[]
  sets: SetLog[]
}

export async function sessionBundle(
  db: ApexDB,
  sessionId: string,
  opts: { includeDeleted?: boolean } = {},
): Promise<SessionBundle | null> {
  const session = await db.sessions.get(sessionId)
  if (!session) return null
  const [slots, sets] = await Promise.all([
    db.slots.where('sessionId').equals(sessionId).toArray(),
    db.sets.where('sessionId').equals(sessionId).toArray(),
  ])
  const keep = <T extends { deletedAt: number | null }>(x: T) =>
    opts.includeDeleted || x.deletedAt === null
  return {
    session,
    slots: slots.filter(keep).sort((a, b) => a.order - b.order),
    sets: sets.filter(keep).sort((a, b) => a.completedAt - b.completedAt || a.order - b.order),
  }
}

export async function listSessions(
  db: ApexDB,
  opts: { limit?: number; includeInProgress?: boolean } = {},
): Promise<SessionRecord[]> {
  const all = await db.sessions.orderBy('startedAt').reverse().toArray()
  return all
    .filter((s) => s.deletedAt === null && (opts.includeInProgress || s.status !== 'in-progress'))
    .slice(0, opts.limit ?? 10_000)
}

function makeSlot(
  ctx: RepoCtx,
  sessionId: string,
  order: number,
  d: SlotDraft,
  addedMidSession: boolean,
): Slot {
  return validate(
    SlotSchema,
    {
      ...baseMeta(ctx),
      deletedAt: null,
      sessionId,
      order,
      exerciseId: d.exerciseId,
      equipmentId: d.equipmentId ?? null,
      role: d.role,
      prescription: d.prescription,
      status: 'pending',
      skipReason: null,
      substitutedFrom: null,
      supersetGroup: d.supersetGroup ?? null,
      addedMidSession,
      ...(d.rationale ? { rationale: d.rationale } : {}),
      ...(d.lastOn ? { lastOn: d.lastOn } : {}),
      ...(d.focusId && d.focusTrial ? { focusId: d.focusId, focusTrial: d.focusTrial } : {}),
      ...(d.planEditId ? { planEditId: d.planEditId } : {}),
      ...(d.test ? { test: true } : {}),
      ...(d.priority ? { priority: d.priority } : {}),
      ...(d.due ? { due: true } : {}),
      ...(d.chosen ? { chosen: true } : {}),
    },
    'planned exercise',
  )
}

export interface StartSessionInput {
  kind: SessionKind
  title: string
  timeBudgetMin: number
  slots: SlotDraft[]
  programId?: string | null
  dayKey?: string | null
  planEstimateSec?: number | null
  /** The athlete's own pace the estimate counts with. */
  pace?: number
  readinessId?: string | null
}

export async function startSession(ctx: RepoCtx, input: StartSessionInput): Promise<SessionRecord> {
  const { db } = ctx
  for (const d of input.slots) {
    if (!(await resolveExercise(db, d.exerciseId)))
      throw new RepoError('reference', 'A planned exercise no longer exists.')
  }
  const now = ctx.clock.now()
  const tz = ctx.clock.timeZone()
  const sessionId = baseMeta(ctx).id
  const slots = input.slots.map((d, i) => makeSlot(ctx, sessionId, i, d, false))
  const session = validate(
    SessionSchema,
    {
      ...baseMeta(ctx),
      id: sessionId,
      deletedAt: null,
      tz,
      localDate: localDateOf(now, tz),
      status: 'in-progress',
      kind: input.kind,
      title: input.title.slice(0, 200) || 'Workout',
      programId: input.programId ?? null,
      dayKey: input.dayKey ?? null,
      // Per-rep timing can produce fractions. Session records store whole seconds.
      planEstimateSec: input.planEstimateSec == null ? null : Math.round(input.planEstimateSec),
      startedAt: now,
      endedAt: null,
      timeBudgetMin: input.timeBudgetMin,
      ...(input.pace ? { pace: input.pace } : {}),
      pauses: [],
      restTimer: null,
      activeSlotId: slots[0]?.id ?? null,
      endReason: null,
      readinessId: input.readinessId ?? null,
    },
    'session',
  )
  return tx(ctx, [db.sessions, db.slots, db.trainingFocuses], async () => {
    const active = await getActiveSession(db)
    if (active)
      throw new RepoError('state', 'A workout is already in progress. Finish or end it first.')
    // A plan preview may outlive its focus. The workout can still start without stale attribution.
    for (const slot of slots) {
      if (!slot.focusId) continue
      const focus = await db.trainingFocuses.get(slot.focusId)
      if (
        focus?.status !== 'active' ||
        focus.trialNumber !== slot.focusTrial ||
        focus.exerciseId !== slot.exerciseId ||
        session.localDate < focus.startedOn ||
        session.localDate >= focus.reviewOn
      ) {
        delete slot.focusId
        delete slot.focusTrial
      }
    }
    await db.sessions.add(session)
    if (slots.length) await db.slots.bulkAdd(slots)
    await writeAudit(ctx, {
      entity: 'session',
      entityId: session.id,
      action: 'create',
      summary: `Started ${input.kind} workout "${session.title}" with ${slots.length} exercises`,
    })
    return session
  })
}

async function mustSession(
  db: ApexDB,
  id: string,
  opts: { inProgress?: boolean } = {},
): Promise<SessionRecord> {
  const s = await db.sessions.get(id)
  if (!s || s.deletedAt !== null) throw new RepoError('not-found', 'Workout not found.')
  if (opts.inProgress && s.status !== 'in-progress')
    throw new RepoError('state', 'This workout has already ended.')
  return s
}

async function bumpSession(
  ctx: RepoCtx,
  s: SessionRecord,
  patch: Partial<SessionRecord>,
): Promise<SessionRecord> {
  const next = validate(
    SessionSchema,
    { ...s, ...patch, rev: s.rev + 1, updatedAt: ctx.clock.now() },
    'session',
  )
  await ctx.db.sessions.put(next)
  return next
}

export async function addSlot(
  ctx: RepoCtx,
  sessionId: string,
  draft: SlotDraft,
  opts: { position?: number; makeActive?: boolean } = {},
): Promise<Slot> {
  const { db } = ctx
  if (!(await resolveExercise(db, draft.exerciseId)))
    throw new RepoError('reference', 'Exercise not found.')
  return tx(ctx, [db.sessions, db.slots], async () => {
    const s = await mustSession(db, sessionId, { inProgress: true })
    const slots = (await db.slots.where('sessionId').equals(sessionId).toArray())
      .filter((x) => x.deletedAt === null)
      .sort((a, b) => a.order - b.order)
    const pos = Math.max(0, Math.min(slots.length, opts.position ?? slots.length))
    const slot = makeSlot(ctx, sessionId, pos, draft, true)
    for (const later of slots.slice(pos))
      await db.slots.put({
        ...later,
        order: later.order + 1,
        rev: later.rev + 1,
        updatedAt: ctx.clock.now(),
      })
    await db.slots.add(slot)
    await bumpSession(ctx, s, opts.makeActive ? { activeSlotId: slot.id } : {})
    await writeAudit(ctx, {
      entity: 'slot',
      entityId: slot.id,
      action: 'create',
      summary: `Added ${draft.exerciseId} mid-workout`,
    })
    return slot
  })
}

export async function reorderSlots(
  ctx: RepoCtx,
  sessionId: string,
  orderedIds: string[],
): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.sessions, db.slots], async () => {
    await mustSession(db, sessionId, { inProgress: true })
    const slots = (await db.slots.where('sessionId').equals(sessionId).toArray()).filter(
      (x) => x.deletedAt === null,
    )
    const ids = new Set(slots.map((s) => s.id))
    if (orderedIds.length !== slots.length || orderedIds.some((id) => !ids.has(id)))
      throw new RepoError('validation', 'Order does not match this workout.')
    for (const [i, id] of orderedIds.entries()) {
      const sl = slots.find((x) => x.id === id)!
      if (sl.order !== i)
        await db.slots.put({ ...sl, order: i, rev: sl.rev + 1, updatedAt: ctx.clock.now() })
    }
    await writeAudit(ctx, {
      entity: 'session',
      entityId: sessionId,
      action: 'update',
      summary: 'Reordered exercises',
    })
  })
}

export async function setActiveSlot(
  ctx: RepoCtx,
  sessionId: string,
  slotId: string,
): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.sessions, db.slots], async () => {
    const s = await mustSession(db, sessionId, { inProgress: true })
    const slot = await db.slots.get(slotId)
    if (!slot || slot.sessionId !== sessionId)
      throw new RepoError('reference', 'Exercise is not part of this workout.')
    if (slot.status === 'skipped') {
      // Left out for time and picked by hand: it is what the athlete wants, all of it.
      const { fullPrescription, ...rest } = slot
      await db.slots.put({
        ...rest,
        ...(fullPrescription ? { chosen: true } : {}),
        status: 'pending',
        skipReason: null,
        rev: slot.rev + 1,
        updatedAt: ctx.clock.now(),
      })
    }
    await bumpSession(ctx, s, { activeSlotId: slotId })
  })
}

/**
 * An exercise the athlete leaves out stays out: more time brings back only what was left out for time.
 * Picked again by hand, it has all its sets.
 */
function leftOutByHand(slot: Slot): Slot {
  const { fullPrescription, ...rest } = slot
  return fullPrescription ? { ...rest, prescription: fullPrescription } : rest
}

export async function skipSlot(ctx: RepoCtx, slotId: string, reason: SkipReason): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.sessions, db.slots], async () => {
    const slot = await db.slots.get(slotId)
    if (!slot) throw new RepoError('not-found', 'Exercise not found in this workout.')
    const s = await mustSession(db, slot.sessionId, { inProgress: true })
    await db.slots.put({
      ...leftOutByHand(slot),
      status: 'skipped',
      skipReason: reason,
      rev: slot.rev + 1,
      updatedAt: ctx.clock.now(),
    })
    if (s.activeSlotId === slotId) {
      const next = (await db.slots.where('sessionId').equals(s.id).toArray())
        .filter(
          (x) =>
            x.deletedAt === null &&
            x.id !== slotId &&
            (x.status === 'pending' || x.status === 'active'),
        )
        .sort((a, b) => a.order - b.order)[0]
      await bumpSession(ctx, s, { activeSlotId: next?.id ?? null })
    }
    await writeAudit(ctx, {
      entity: 'slot',
      entityId: slotId,
      action: 'update',
      summary: `Skipped (${reason})`,
    })
  })
}

/**
 * Swap an exercise (e.g. equipment busy). The original stays as "skipped" with the reason; the
 * substitute is inserted right after it, takes over the sets still to do and becomes active. Loads are
 * cleared because they do not transfer between exercises.
 */
export async function substituteSlot(
  ctx: RepoCtx,
  slotId: string,
  exerciseId: string,
  reason: SkipReason,
  equipmentId: string | null = null,
): Promise<Slot> {
  const { db } = ctx
  const ex = await resolveExercise(db, exerciseId)
  if (!ex) throw new RepoError('reference', 'Substitute exercise not found.')
  return tx(ctx, [db.sessions, db.slots, db.sets], async () => {
    const orig = await db.slots.get(slotId)
    if (!orig) throw new RepoError('not-found', 'Exercise not found in this workout.')
    const s = await mustSession(db, orig.sessionId, { inProgress: true })
    const slots = (await db.slots.where('sessionId').equals(s.id).toArray())
      .filter((x) => x.deletedAt === null)
      .sort((a, b) => a.order - b.order)
    const logged = (await db.sets.where('slotId').equals(slotId).toArray()).filter((x) => x.deletedAt === null).length
    const prescription: PlannedSet[] = swappedSets(ex, orig.prescription, logged)
    const next = makeSlot(
      ctx,
      s.id,
      orig.order + 1,
      {
        exerciseId,
        equipmentId,
        role: orig.role,
        prescription,
        supersetGroup: orig.supersetGroup,
        ...(orig.priority ? { priority: orig.priority } : {}),
        ...(orig.exerciseId === exerciseId
          ? { focusId: orig.focusId, focusTrial: orig.focusTrial }
          : {}),
      },
      true,
    )
    next.substitutedFrom = orig.id
    for (const later of slots.filter((x) => x.order > orig.order))
      await db.slots.put({
        ...later,
        order: later.order + 1,
        rev: later.rev + 1,
        updatedAt: ctx.clock.now(),
      })
    await db.slots.put({
      ...leftOutByHand(orig),
      status: 'skipped',
      skipReason: reason,
      rev: orig.rev + 1,
      updatedAt: ctx.clock.now(),
    })
    await db.slots.add(next)
    await bumpSession(ctx, s, { activeSlotId: next.id })
    await writeAudit(ctx, {
      entity: 'slot',
      entityId: next.id,
      action: 'create',
      summary: `Substituted ${orig.exerciseId} → ${exerciseId} (${reason})`,
    })
    return next
  })
}

export interface LogSetInput {
  opId: string
  sessionId: string
  slotId: string | null
  exerciseId: string
  equipmentId: string | null
  setType: SetLog['setType']
  side: SetLog['side']
  entered: EnteredMass | null
  assistanceEntered?: EnteredMass | null
  bandLabel?: string | null
  reps: number | null
  failedReps?: number | null
  completed?: boolean
  durationSec: number | null
  durationMeasured: boolean
  rir: number | null
  rpe: number | null
  tempo?: SetLog['tempo']
  isometricAngle?: number | null
  standard?: SetStandard | null
  verification?: SetLog['verification']
  stickingPoint?: SetLog['stickingPoint']
  braceLoss?: boolean
  braceAssessment?: SetLog['braceAssessment']
  phaseAssessment?: SetLog['phaseAssessment']
  techniqueNote?: string | null
  painScore?: number | null
  painRegion?: SetLog['painRegion']
  note?: string | null
  planned?: PlannedSet | null
  startedAt?: number | null
  /** Rest to start after this set (seconds); 0/null = no timer. */
  restAfterSec: number | null
}

/**
 * Logs a set. Idempotent: a repeated call with the same opId returns the existing set instead of
 * creating a duplicate (double taps, retries after reload).
 */
export async function logSet(
  ctx: RepoCtx,
  input: LogSetInput,
): Promise<{ set: SetLog; duplicate: boolean }> {
  const { db } = ctx
  const ex = await resolveExercise(db, input.exerciseId)
  if (!ex) throw new RepoError('reference', 'Exercise not found.')
  return tx(ctx, [db.sessions, db.slots, db.sets, db.bodyMetrics], async () => {
    const existing = await db.sets.where('opId').equals(input.opId).first()
    if (existing) return { set: existing, duplicate: true }
    const s = await mustSession(db, input.sessionId, { inProgress: true })
    let slot: Slot | undefined
    if (input.slotId) {
      slot = await db.slots.get(input.slotId)
      if (!slot || slot.sessionId !== s.id || slot.deletedAt !== null)
        throw new RepoError('reference', 'Exercise is not part of this workout.')
      if (slot.exerciseId !== input.exerciseId)
        throw new RepoError('reference', 'Set does not match the planned exercise.')
    }
    const now = ctx.clock.now()
    const tz = ctx.clock.timeZone()
    const sessionSets = (await db.sets.where('sessionId').equals(s.id).toArray()).filter(
      (x) => x.deletedAt === null,
    )
    const prev = sessionSets.sort((a, b) => b.completedAt - a.completedAt)[0]
    let bodyMassKg: number | null = null
    if (
      ex.loadConvention === 'bodyweight-plus' ||
      ex.loadConvention === 'assistance' ||
      ex.loadConvention === 'none'
    ) {
      const bm = (await db.bodyMetrics.orderBy('measuredAt').reverse().toArray()).find(
        (b) => b.deletedAt === null,
      )
      bodyMassKg = bm?.valueKg ?? null
    }
    const unloaded =
      ex.loadConvention === 'none' ||
      ex.loadConvention === 'band' ||
      ex.loadConvention === 'assistance'
    const startedAt = input.startedAt ?? null
    const rec = validate(
      SetLogSchema,
      {
        ...baseMeta(ctx, sourceFor(ctx)),
        deletedAt: null,
        tz,
        localDate: localDateOf(now, tz),
        sessionId: s.id,
        slotId: slot?.id ?? null,
        exerciseId: input.exerciseId,
        equipmentId: input.equipmentId,
        opId: input.opId,
        order: sessionSets.length,
        setType: input.setType,
        side: input.side,
        loadConvention: ex.loadConvention,
        loadKg: unloaded ? null : input.entered ? enteredToKg(input.entered) : 0,
        entered: unloaded ? null : input.entered,
        assistanceKg:
          ex.loadConvention === 'assistance'
            ? input.assistanceEntered
              ? enteredToKg(input.assistanceEntered)
              : 0
            : null,
        bodyMassKg,
        bandLabel: ex.loadConvention === 'band' ? (input.bandLabel ?? null) : null,
        reps: input.reps,
        failedReps: input.failedReps ?? null,
        completed: input.completed ?? true,
        durationSec: input.durationSec,
        durationMeasured: input.durationMeasured,
        rir: input.rir,
        rpe: input.rpe,
        tempo: input.tempo ?? null,
        isometricAngle: input.isometricAngle ?? null,
        romNote: null,
        standard: input.standard ?? null,
        verification: input.verification ?? 'none',
        stickingPoint: input.stickingPoint ?? null,
        ...(input.braceAssessment !== undefined
          ? { braceAssessment: input.braceAssessment, braceLoss: input.braceAssessment === 'lost' }
          : input.braceLoss !== undefined ? { braceLoss: input.braceLoss } : {}),
        ...(input.phaseAssessment !== undefined ? { phaseAssessment: input.phaseAssessment } : {}),
        techniqueNote: input.techniqueNote ?? null,
        painScore: input.painScore ?? null,
        painRegion: input.painRegion ?? null,
        note: input.note ?? null,
        planned: input.planned ?? null,
        startedAt,
        completedAt: now,
        restBeforeSec:
          startedAt !== null && prev
            ? Math.max(0, Math.round((startedAt - prev.completedAt) / 1000))
            : null,
      },
      'set',
    )
    await db.sets.add(rec)
    if (slot) {
      const slotSets = sessionSets.filter((x) => x.slotId === slot!.id).length + 1
      const done = slot.prescription.length > 0 && slotSets >= slot.prescription.length
      const status: Slot['status'] = done ? 'done' : 'active'
      if (slot.status !== status)
        await db.slots.put({ ...slot, status, skipReason: null, rev: slot.rev + 1, updatedAt: now })
    }
    const rest =
      input.restAfterSec && input.restAfterSec > 0
        ? startRest(now, input.restAfterSec, rec.id)
        : null
    await bumpSession(ctx, s, { restTimer: rest, activeSlotId: slot?.id ?? s.activeSlotId })
    await writeAudit(ctx, {
      entity: 'set',
      entityId: rec.id,
      action: 'create',
      summary: `Logged ${input.setType} set of ${input.exerciseId}`,
    })
    return { set: rec, duplicate: false }
  })
}

export type SetPatch = Partial<
  Pick<
    SetLog,
    | 'setType'
    | 'side'
    | 'reps'
    | 'failedReps'
    | 'completed'
    | 'durationSec'
    | 'rir'
    | 'rpe'
    | 'tempo'
    | 'isometricAngle'
    | 'romNote'
    | 'standard'
    | 'verification'
    | 'stickingPoint'
    | 'braceLoss'
    | 'braceAssessment'
    | 'phaseAssessment'
    | 'techniqueNote'
    | 'painScore'
    | 'painRegion'
    | 'note'
    | 'bandLabel'
  >
> & { entered?: EnteredMass | null; assistanceEntered?: EnteredMass | null }

/** Edits a logged set (any time, including after the session). Audited; analytics recompute live. */
export async function updateSet(
  ctx: RepoCtx,
  setId: string,
  patch: SetPatch,
  expectedRev?: number,
): Promise<SetLog> {
  const { db } = ctx
  return tx(ctx, [db.sets, db.slots], async () => {
    const cur = await db.sets.get(setId)
    if (!cur || cur.deletedAt !== null) throw new RepoError('not-found', 'Set not found.')
    if (expectedRev !== undefined && cur.rev !== expectedRev)
      throw new RepoError(
        'conflict',
        'This set changed in another tab. Reopen it to see the latest values.',
      )
    const { entered, assistanceEntered, ...rest } = patch
    const unloaded =
      cur.loadConvention === 'none' ||
      cur.loadConvention === 'band' ||
      cur.loadConvention === 'assistance'
    const next = validate(
      SetLogSchema,
      {
        ...cur,
        ...rest,
        ...(rest.durationSec !== undefined && rest.durationSec !== cur.durationSec ? { durationMeasured: false } : {}),
        ...(rest.braceAssessment !== undefined ? { braceLoss: rest.braceAssessment === 'lost' } : {}),
        ...(entered !== undefined && !unloaded
          ? { entered, loadKg: entered ? enteredToKg(entered) : 0 }
          : {}),
        ...(assistanceEntered !== undefined && cur.loadConvention === 'assistance'
          ? { assistanceKg: assistanceEntered ? enteredToKg(assistanceEntered) : 0 }
          : {}),
        rev: cur.rev + 1,
        updatedAt: ctx.clock.now(),
      },
      'set',
    )
    await db.sets.put(next)
    await writeAudit(ctx, {
      entity: 'set',
      entityId: setId,
      action: 'update',
      summary: `Edited ${Object.keys(patch).join(', ')}`,
      before: cur,
      after: next,
    })
    return next
  })
}

async function refreshSlotStatus(ctx: RepoCtx, slotId: string | null): Promise<void> {
  if (!slotId) return
  const slot = await ctx.db.slots.get(slotId)
  if (!slot || slot.status === 'skipped') return
  const n = (await ctx.db.sets.where('slotId').equals(slotId).toArray()).filter(
    (x) => x.deletedAt === null,
  ).length
  const status = statusFor(n, slot.prescription.length)
  if (status !== slot.status)
    await ctx.db.slots.put({ ...slot, status, rev: slot.rev + 1, updatedAt: ctx.clock.now() })
}

export async function deleteSet(ctx: RepoCtx, setId: string): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.sets, db.slots, db.sessions], async () => {
    const cur = await db.sets.get(setId)
    if (!cur || cur.deletedAt !== null) throw new RepoError('not-found', 'Set not found.')
    await db.sets.put({
      ...cur,
      deletedAt: ctx.clock.now(),
      rev: cur.rev + 1,
      updatedAt: ctx.clock.now(),
    })
    await refreshSlotStatus(ctx, cur.slotId)
    const s = await db.sessions.get(cur.sessionId)
    if (s && s.restTimer?.afterSetId === setId) await bumpSession(ctx, s, { restTimer: null })
    await writeAudit(ctx, {
      entity: 'set',
      entityId: setId,
      action: 'delete',
      summary: 'Deleted set',
    })
  })
}

export async function restoreSet(ctx: RepoCtx, setId: string): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.sets, db.slots], async () => {
    const cur = await db.sets.get(setId)
    if (!cur) throw new RepoError('not-found', 'Set not found.')
    if (cur.deletedAt === null) return
    await db.sets.put({ ...cur, deletedAt: null, rev: cur.rev + 1, updatedAt: ctx.clock.now() })
    await refreshSlotStatus(ctx, cur.slotId)
    await writeAudit(ctx, {
      entity: 'set',
      entityId: setId,
      action: 'restore',
      summary: 'Restored set (undo)',
    })
  })
}

export async function adjustRestTimer(
  ctx: RepoCtx,
  sessionId: string,
  deltaSec: number,
): Promise<void> {
  await tx(ctx, [ctx.db.sessions], async () => {
    const s = await mustSession(ctx.db, sessionId, { inProgress: true })
    if (!s.restTimer) return
    await bumpSession(ctx, s, { restTimer: adjustRest(s.restTimer, deltaSec, ctx.clock.now()) })
  })
}

export async function clearRestTimer(ctx: RepoCtx, sessionId: string): Promise<void> {
  await tx(ctx, [ctx.db.sessions], async () => {
    const s = await mustSession(ctx.db, sessionId, { inProgress: true })
    if (s.restTimer) await bumpSession(ctx, s, { restTimer: null })
  })
}

export async function startRestTimer(
  ctx: RepoCtx,
  sessionId: string,
  seconds: number,
): Promise<void> {
  await tx(ctx, [ctx.db.sessions], async () => {
    const s = await mustSession(ctx.db, sessionId, { inProgress: true })
    await bumpSession(ctx, s, { restTimer: startRest(ctx.clock.now(), seconds, null) })
  })
}

export async function pauseSession(ctx: RepoCtx, sessionId: string): Promise<void> {
  await tx(ctx, [ctx.db.sessions], async () => {
    const s = await mustSession(ctx.db, sessionId, { inProgress: true })
    if (s.pauses.some((p) => p.end === null)) return
    await bumpSession(ctx, s, {
      pauses: [...s.pauses, { start: ctx.clock.now(), end: null }],
      restTimer: null,
    })
    await writeAudit(ctx, {
      entity: 'session',
      entityId: sessionId,
      action: 'update',
      summary: 'Paused',
    })
  })
}

export async function resumeSession(ctx: RepoCtx, sessionId: string): Promise<void> {
  await tx(ctx, [ctx.db.sessions], async () => {
    const s = await mustSession(ctx.db, sessionId, { inProgress: true })
    if (!s.pauses.some((p) => p.end === null)) return
    await bumpSession(ctx, s, {
      pauses: s.pauses.map((p) => (p.end === null ? { ...p, end: ctx.clock.now() } : p)),
    })
    await writeAudit(ctx, {
      entity: 'session',
      entityId: sessionId,
      action: 'update',
      summary: 'Resumed',
    })
  })
}

export async function setTimeBudget(
  ctx: RepoCtx,
  sessionId: string,
  minutes: number,
): Promise<void> {
  await tx(ctx, [ctx.db.sessions], async () => {
    const s = await mustSession(ctx.db, sessionId, { inProgress: true })
    await bumpSession(ctx, s, { timeBudgetMin: Math.round(minutes) })
    await writeAudit(ctx, {
      entity: 'session',
      entityId: sessionId,
      action: 'update',
      summary: `Time budget → ${minutes} min`,
    })
  })
}

/** What a workout looked like before it was fitted to the time left. */
export interface FitBefore {
  sessionId: string
  timeBudgetMin: number
  /** The exercise under way, when fitting moved on from it. */
  activeSlotId?: string | null
  slots: Pick<Slot, 'id' | 'prescription' | 'fullPrescription' | 'status' | 'skipReason'>[]
}

const statusFor = (logged: number, planned: number): Slot['status'] =>
  planned > 0 && logged >= planned ? 'done' : logged > 0 ? 'active' : 'pending'

/**
 * Fits the rest of a running workout to the minutes left, or brings everything back (null). Works
 * from what is stored at that moment, in one transaction, so a set logged meanwhile is never lost.
 */
export async function fitSession(
  ctx: RepoCtx,
  sessionId: string,
  minutesLeft: number | null,
): Promise<{ changes: RefitChange[]; before: FitBefore }> {
  const { db } = ctx
  return tx(ctx, [db.sessions, db.slots, db.sets, db.exercises], async () => {
    const s = await mustSession(db, sessionId, { inProgress: true })
    const now = ctx.clock.now()
    const { slots, sets } = (await sessionBundle(db, sessionId))!
    const known = new Map<string, CatalogExercise | undefined>()
    for (const { exerciseId } of slots) known.set(exerciseId, await resolveExercise(db, exerciseId))
    const fit = refitWorkout({
      slots,
      sets,
      leftSec: minutesLeft === null ? Infinity : minutesLeft * 60 - restLeft(s, slots, sets, now),
      pace: s.pace,
      exerciseOf: (id) => known.get(id),
    })
    const elapsed = activeElapsedSec(s.startedAt, s.pauses, now)
    const budget = minutesLeft === null
      ? Math.max(s.timeBudgetMin, Math.ceil((elapsed + fit.remainingSec) / 60))
      : Math.round(elapsed / 60 + minutesLeft)
    const before: FitBefore = { sessionId, timeBudgetMin: s.timeBudgetMin, slots: [] }
    const changed = new Map<string, Slot>()
    for (const c of fit.changes) {
      const { fullPrescription, ...slot } = slots.find((x) => x.id === c.slotId)!
      before.slots.push({ id: slot.id, prescription: slot.prescription, status: slot.status, skipReason: slot.skipReason, ...(fullPrescription ? { fullPrescription } : {}) })
      const out = c.kind === 'out'
      const next = validate(SlotSchema, {
        ...slot,
        prescription: c.prescription,
        ...(c.fullPrescription ? { fullPrescription: c.fullPrescription } : {}),
        status: out ? 'skipped' : statusFor(sets.filter((x) => x.slotId === slot.id).length, c.prescription.length),
        skipReason: out ? 'time' : null,
        rev: slot.rev + 1,
        updatedAt: now,
      }, 'planned exercise')
      changed.set(slot.id, next)
      await db.slots.put(next)
    }
    const patch: Partial<SessionRecord> = { timeBudgetMin: Math.min(240, Math.max(5, budget)) }
    if (s.activeSlotId && changed.get(s.activeSlotId)?.status === 'skipped') {
      before.activeSlotId = s.activeSlotId
      patch.activeSlotId = nextOpenSlot(slots.map((x) => changed.get(x.id) ?? x), sets, s.activeSlotId)?.id ?? null
    }
    await bumpSession(ctx, s, patch)
    await writeAudit(ctx, {
      entity: 'session',
      entityId: sessionId,
      action: 'update',
      summary: `${minutesLeft === null ? 'Brought everything back' : `Fitted the rest to ${Math.round(minutesLeft)} min`}: ${fit.changes.length} exercises changed`,
    })
    return { changes: fit.changes, before }
  })
}

/** Takes the last fit back. Sets logged since then stay, and so does what the athlete left out or swapped. */
export async function undoFit(ctx: RepoCtx, before: FitBefore): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.sessions, db.slots, db.sets], async () => {
    const s = await mustSession(db, before.sessionId, { inProgress: true })
    for (const was of before.slots) {
      const cur = await db.slots.get(was.id)
      if (!cur || cur.deletedAt !== null || (cur.status === 'skipped' && !cur.fullPrescription)) continue
      const { fullPrescription: _, ...slot } = cur
      const logged = (await db.sets.where('slotId').equals(was.id).toArray()).filter((x) => x.deletedAt === null).length
      await db.slots.put({
        ...slot,
        ...was,
        status: was.status === 'skipped' && !logged ? 'skipped' : statusFor(logged, was.prescription.length),
        ...(logged ? { skipReason: null } : {}),
        rev: slot.rev + 1,
        updatedAt: ctx.clock.now(),
      })
    }
    const under = before.activeSlotId ? await db.slots.get(before.activeSlotId) : undefined
    await bumpSession(ctx, s, { timeBudgetMin: before.timeBudgetMin, ...(under && under.status !== 'skipped' ? { activeSlotId: under.id } : {}) })
    await writeAudit(ctx, { entity: 'session', entityId: s.id, action: 'restore', summary: 'Took back fitting the workout to the time left' })
  })
}

const END_TO_SKIP: Record<EndReason, SkipReason> = {
  completed: 'other',
  time: 'time',
  fatigue: 'fatigue',
  pain: 'pain',
  equipment: 'equipment-missing',
  other: 'other',
}

function finalSlotState(slot: Slot, sets: readonly SetLog[], reason: EndReason): Partial<Slot> {
  const count = sets.filter((set) => set.slotId === slot.id).length
  if (slot.status === 'pending' || (slot.status === 'active' && count < slot.prescription.length)) {
    return count > 0
      ? { status: 'done', skipReason: null }
      : { status: 'skipped', skipReason: END_TO_SKIP[reason] }
  }
  return {}
}

function finalSessionState(
  session: SessionRecord,
  endReason: EndReason,
  endedAt: number,
  setCount: number,
): Partial<SessionRecord> {
  return {
    status: setCount ? 'completed' : 'abandoned',
    endedAt,
    endReason,
    restTimer: null,
    activeSlotId: null,
    pauses: session.pauses.map((p) => (p.end === null ? { ...p, end: endedAt } : p)),
  }
}

export async function endSession(
  ctx: RepoCtx,
  sessionId: string,
  opts: { reason: EndReason; notes?: string; nextSessionNote?: string },
): Promise<SessionRecord> {
  const { db } = ctx
  return tx(ctx, [db.sessions, db.slots, db.sets], async () => {
    const s = await mustSession(db, sessionId, { inProgress: true })
    const now = ctx.clock.now()
    const sets = (await db.sets.where('sessionId').equals(sessionId).toArray()).filter(
      (x) => x.deletedAt === null,
    )
    const slots = (await db.slots.where('sessionId').equals(sessionId).toArray()).filter(
      (x) => x.deletedAt === null,
    )
    for (const sl of slots) {
      const final = finalSlotState(sl, sets, opts.reason)
      if (final.status) {
        await db.slots.put({
          ...sl,
          ...final,
          rev: sl.rev + 1,
          updatedAt: now,
        })
      }
    }
    const next = await bumpSession(ctx, s, {
      ...finalSessionState(s, opts.reason, now, sets.length),
      ...(opts.notes ? { notes: opts.notes } : {}),
      ...(opts.nextSessionNote ? { nextSessionNote: opts.nextSessionNote } : {}),
    })
    await writeAudit(ctx, {
      entity: 'session',
      entityId: sessionId,
      action: 'update',
      summary: `Ended (${opts.reason}) with ${sets.length} sets`,
    })
    return next
  })
}

export async function updateSessionInfo(
  ctx: RepoCtx,
  sessionId: string,
  patch: { title?: string; notes?: string; nextSessionNote?: string },
): Promise<void> {
  await tx(ctx, [ctx.db.sessions], async () => {
    const s = await mustSession(ctx.db, sessionId)
    await bumpSession(ctx, s, patch)
    await writeAudit(ctx, {
      entity: 'session',
      entityId: sessionId,
      action: 'update',
      summary: `Edited ${Object.keys(patch).join(', ')}`,
    })
  })
}

/** Soft-deletes a session with its slots and sets. Active discards require confirming the set count. */
export async function deleteSession(
  ctx: RepoCtx,
  sessionId: string,
  opts?: { confirmedActiveSetCount: number },
): Promise<number> {
  const { db } = ctx
  return tx(ctx, [db.sessions, db.slots, db.sets], async () => {
    const s = await mustSession(db, sessionId, { inProgress: opts !== undefined })
    const stamp = ctx.clock.now()
    const slots = (await db.slots.where('sessionId').equals(sessionId).toArray()).filter(
      (x) => x.deletedAt === null,
    )
    const sets = (await db.sets.where('sessionId').equals(sessionId).toArray()).filter(
      (x) => x.deletedAt === null,
    )
    if (opts && opts.confirmedActiveSetCount !== sets.length)
      throw new RepoError('conflict', 'Your logged sets changed. Review the workout and try again.')
    for (const x of slots) {
      await db.slots.put({
        ...x,
        ...(opts ? finalSlotState(x, sets, 'other') : {}),
        deletedAt: stamp,
        rev: x.rev + 1,
        updatedAt: stamp,
      })
    }
    for (const x of sets)
      await db.sets.put({ ...x, deletedAt: stamp, rev: x.rev + 1, updatedAt: stamp })
    await db.sessions.put({
      ...s,
      deletedAt: stamp,
      status: s.status === 'in-progress' ? 'abandoned' : s.status,
      restTimer: null,
      // Undoing a discard returns the finished record without reopening an active workout.
      ...(opts ? finalSessionState(s, 'other', stamp, sets.length) : {}),
      rev: s.rev + 1,
      updatedAt: stamp,
    })
    await writeAudit(ctx, {
      entity: 'session',
      entityId: sessionId,
      action: 'delete',
      summary: `Deleted workout with ${sets.length} sets`,
    })
    return stamp
  })
}

export async function restoreSession(ctx: RepoCtx, sessionId: string): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.sessions, db.slots, db.sets], async () => {
    const s = await db.sessions.get(sessionId)
    if (!s || s.deletedAt === null) return
    const stamp = s.deletedAt
    const now = ctx.clock.now()
    for (const x of await db.slots.where('sessionId').equals(sessionId).toArray())
      if (x.deletedAt === stamp)
        await db.slots.put({ ...x, deletedAt: null, rev: x.rev + 1, updatedAt: now })
    for (const x of await db.sets.where('sessionId').equals(sessionId).toArray())
      if (x.deletedAt === stamp)
        await db.sets.put({ ...x, deletedAt: null, rev: x.rev + 1, updatedAt: now })
    await db.sessions.put({ ...s, deletedAt: null, rev: s.rev + 1, updatedAt: now })
    await writeAudit(ctx, {
      entity: 'session',
      entityId: sessionId,
      action: 'restore',
      summary: 'Restored workout',
    })
  })
}

/** Slot drafts that repeat what was actually performed in a past session. */
export function draftsFromSession(bundle: SessionBundle): SlotDraft[] {
  const out: SlotDraft[] = []
  for (const sl of bundle.slots) {
    const sets = bundle.sets.filter((x) => x.slotId === sl.id && x.completed)
    if (!sets.length) continue
    const ex = getExercise(sl.exerciseId)
    const rest =
      sl.prescription.find((p) => p.setType !== 'warmup')?.restSec ?? ex?.typical.restSec[0] ?? 120
    out.push({
      exerciseId: sl.exerciseId,
      equipmentId: sl.equipmentId,
      role: sl.role,
      supersetGroup: sl.supersetGroup,
      prescription: sets.map((x) => ({
        setType: x.setType,
        targetReps: x.reps,
        targetRepsMax: null,
        targetLoadKg: x.loadKg,
        targetRir: x.rir,
        targetDurationSec: x.durationSec !== null ? Math.round(x.durationSec) : null,
        restSec: x.setType === 'warmup' ? 60 : rest,
        tempo: x.tempo,
        side: x.side,
      })),
    })
  }
  return out
}

/** Replaces the not-yet-logged part of a slot's plan (e.g. add warm-ups before starting, add a set). */
export async function updateSlotPrescription(
  ctx: RepoCtx,
  slotId: string,
  prescription: PlannedSet[],
  /** Only to take a change back: what the workout had left out before it. */
  fullPrescription?: PlannedSet[],
): Promise<Slot> {
  const { db } = ctx
  return tx(ctx, [db.slots, db.sets], async () => {
    const slot = await db.slots.get(slotId)
    if (!slot || slot.deletedAt !== null)
      throw new RepoError('not-found', 'Exercise not found in this workout.')
    const logged = (await db.sets.where('slotId').equals(slotId).toArray()).filter(
      (x) => x.deletedAt === null,
    ).length
    const keep = slot.prescription.slice(0, logged)
    const same = prescription.slice(0, keep.length).every((p, i) => p.setType === keep[i]!.setType)
    if (!same) throw new RepoError('state', 'Sets already logged cannot be re-planned.')
    // Sets the athlete changed are the plan now; nothing is left to bring back for this exercise.
    const { fullPrescription: _, ...rest } = slot
    const next = validate(
      SlotSchema,
      {
        ...rest,
        ...(fullPrescription ? { fullPrescription } : {}),
        prescription,
        status:
          logged >= prescription.length && prescription.length > 0
            ? 'done'
            : logged > 0
              ? 'active'
              : slot.status === 'done'
                ? 'active'
                : slot.status,
        rev: slot.rev + 1,
        updatedAt: ctx.clock.now(),
      },
      'planned exercise',
    )
    await db.slots.put(next)
    await writeAudit(ctx, {
      entity: 'slot',
      entityId: slotId,
      action: 'update',
      summary: `Plan now ${prescription.length} sets`,
    })
    return next
  })
}

export async function setSlotEquipment(
  ctx: RepoCtx,
  slotId: string,
  equipmentId: string | null,
): Promise<void> {
  const { db } = ctx
  await tx(ctx, [db.slots, db.equipment], async () => {
    const slot = await db.slots.get(slotId)
    if (!slot) throw new RepoError('not-found', 'Exercise not found in this workout.')
    if (equipmentId && !(await db.equipment.get(equipmentId)))
      throw new RepoError('reference', 'Equipment not found.')
    await db.slots.put({ ...slot, equipmentId, rev: slot.rev + 1, updatedAt: ctx.clock.now() })
  })
}
