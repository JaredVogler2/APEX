import { describe, expect, it } from 'vitest'
import { onboardedDb } from '../../test/fixtures'
import { addEquipment, listEquipment, removeEquipment, restoreEquipment } from './equipment'
import { addSymptom, deleteSymptomPermanently, listRestrictions, listSymptoms, NO_RED_FLAGS, putBackSymptom, removeRestriction, restoreRestriction, saveRestriction } from './symptoms'
import { deleteTemplate, listTemplates, restoreTemplate, saveTemplate } from './templates'

const same = <T extends { rev: number; updatedAt: number }>(now: T | undefined, before: T) => expect(now && { ...now, rev: before.rev, updatedAt: before.updatedAt }).toEqual(before)

describe('what was deleted by mistake comes back as it was', () => {
  it('a saved template', async () => {
    const { db, ctx } = await onboardedDb()
    await saveTemplate(ctx, { name: 'Push', timeBudgetMin: 40, slots: [{ exerciseId: 'bench-press', equipmentId: null, role: 'main', prescription: [], supersetGroup: null }] })
    const before = (await listTemplates(db))[0]!
    await deleteTemplate(ctx, before.id)
    expect(await listTemplates(db)).toEqual([])
    await restoreTemplate(ctx, before.id)
    same((await listTemplates(db))[0], before)
  })

  it('equipment', async () => {
    const { db, ctx } = await onboardedDb()
    await addEquipment(ctx, { kind: 'barbell', name: 'Old bar', unit: 'lb', available: true, barWeight: 45 } as Parameters<typeof addEquipment>[1])
    const before = (await listEquipment(db)).find((e) => e.name === 'Old bar')!
    await removeEquipment(ctx, before.id)
    expect((await listEquipment(db)).some((e) => e.id === before.id)).toBe(false)
    await restoreEquipment(ctx, before.id)
    same((await listEquipment(db)).find((e) => e.id === before.id), before)
  })

  it('a restriction, which counts again from then on', async () => {
    const { db, ctx } = await onboardedDb()
    await saveRestriction(ctx, { origin: 'clinician', rule: 'avoid', regions: ['elbow'], exerciseIds: [], patterns: [], maxLoadKg: null, startsOn: '2026-11-02', reviewOn: null, active: true })
    const before = (await listRestrictions(db))[0]!
    await removeRestriction(ctx, before.id)
    expect((await listRestrictions(db)).filter((r) => r.active)).toEqual([])
    await restoreRestriction(ctx, before.id)
    same((await listRestrictions(db)).find((r) => r.active), before)
  })

  it('a check-in, of which nothing is stored in between', async () => {
    const { db, ctx } = await onboardedDb()
    const before = await addSymptom(ctx, { phase: 'general', region: 'knee', side: null, pain: 3, quality: null, morningStiffnessMin: null, redFlags: NO_RED_FLAGS, sessionId: null, exerciseId: null, note: 'Synthetic note' })
    const gone = await deleteSymptomPermanently(ctx, before.id)
    expect(await db.symptoms.count()).toBe(0)
    expect(JSON.stringify(await db.auditEvents.toArray())).not.toContain('Synthetic note')
    await putBackSymptom(ctx, gone)
    same((await listSymptoms(db))[0], before)
  })
})
