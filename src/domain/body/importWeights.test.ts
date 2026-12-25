import { describe, expect, it } from 'vitest'
import { kgOf, parseDateCell, parseWeightCsv, planImport, scanAppleHealth } from './importWeights'

const today = '2026-11-28'

describe('body-weight import', () => {
  it('reads CSV with headers, units from the header, a unit column or the default', () => {
    const r = parseWeightCsv('Date,Weight (lb)\n2026-11-01,198.4\n2026-11-02,197.9\n', {
      defaultUnit: 'kg',
      today,
    })
    expect(r.rows).toEqual([
      { localDate: '2026-11-01', at: Date.UTC(2026, 10, 1, 12), value: 198.4, unit: 'lb' },
      { localDate: '2026-11-02', at: Date.UTC(2026, 10, 2, 12), value: 197.9, unit: 'lb' },
    ])
    const u = parseWeightCsv('date;weight;unit\n2026-10-01;90,5;kg\n2026-10-02;200;lb', {
      defaultUnit: 'lb',
      today,
    })
    expect(u.rows.map((x) => [x.value, x.unit])).toEqual([
      [90.5, 'kg'],
      [200, 'lb'],
    ])
    expect(parseWeightCsv('2026-10-01,88\n', { defaultUnit: 'kg', today }).rows[0]).toMatchObject({
      value: 88,
      unit: 'kg',
    })
  })

  it('reads a decimal comma in any kind of file, and never as ten times the weight', () => {
    const values = (text: string) => parseWeightCsv(text, { defaultUnit: 'kg', today }).rows.map((x) => x.value)
    expect(values('date,weight\n2026-10-01,"82,5"\n2026-10-02,"83,1 kg"\n')).toEqual([82.5, 83.1])
    expect(values('date\tweight\n2026-10-01\t82,5\n')).toEqual([82.5])
    expect(parseWeightCsv('date,weight\n2026-10-01,"18,54"\n', { defaultUnit: 'lb', today }).rows).toEqual([])
  })

  it('refuses ambiguous, impossible, future and implausible rows instead of guessing', () => {
    const r = parseWeightCsv(
      'date,weight\n03/04/2026,200\n13/04/2026,200\n2026-02-30,200\n2027-01-01,200\n2026-05-01,9\n2026-05-02,abc\n2026-05-03,200\n2026-05-03,200',
      { defaultUnit: 'lb', today },
    )
    expect(r.rows.map((x) => x.localDate)).toEqual(['2026-04-13', '2026-05-03'])
    expect(r.skipped.map((s) => s.reason)).toEqual([
      'Ambiguous date 03/04/2026 (day/month order) — use YYYY-MM-DD',
      'Not a real date: 2026-02-30',
      'Future date 2027-01-01',
      'Implausible weight 9 lb',
      'No weight value: abc',
      'Repeated in the file',
    ])
    expect(parseDateCell('12/25/2026')).toEqual({
      date: '2026-12-25',
      at: Date.UTC(2026, 11, 25, 12),
    })
  })

  it('reads Apple Health body-mass records with their time zone, ignoring other records', () => {
    const xml = `<?xml version="1.0"?><HealthData>
      <Record type="HKQuantityTypeIdentifierStepCount" unit="count" startDate="2026-11-01 07:00:00 -0600" value="1000"/>
      <Record type="HKQuantityTypeIdentifierBodyMass" sourceName="Scale" unit="lb" creationDate="2026-11-01 07:10:00 -0600" startDate="2026-11-01 23:30:00 -0600" endDate="2026-11-01 23:30:00 -0600" value="198.4"/>
      <Record type="HKQuantityTypeIdentifierBodyMass" unit="kg" startDate="2026-11-03 08:00:00 +0100" value="90.1"/>
      <Record type="HKQuantityTypeIdentifierBodyMass" unit="st" startDate="2026-11-04 08:00:00 +0000" value="14"/>
    </HealthData>`
    const r = scanAppleHealth(xml, { tz: 'America/Chicago', today })
    expect(r.rows).toHaveLength(2)
    expect(r.rows[0]).toMatchObject({
      localDate: '2026-11-01',
      value: 198.4,
      unit: 'lb',
      at: Date.UTC(2026, 10, 2, 5, 30),
    })
    expect(r.rows[1]).toMatchObject({ localDate: '2026-11-03', value: 90.1, unit: 'kg' })
    expect(r.skipped).toEqual([{ line: 3, reason: 'Unreadable record (st)' }])
  })

  it('skips weigh-ins already logged (same day and weight) but keeps a second weigh-in that day', () => {
    const rows = parseWeightCsv(
      'date,weight (kg)\n2026-11-01,90\n2026-11-01,90.8\n2026-11-02,89.5',
      { defaultUnit: 'kg', today },
    ).rows
    const plan = planImport([{ localDate: '2026-11-01', kg: 90.02 }], rows)
    expect(plan.duplicates).toBe(1)
    expect(plan.fresh.map((w) => kgOf(w))).toEqual([90.8, 89.5])
  })
})
