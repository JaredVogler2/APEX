import { describe, expect, it } from 'vitest'
import { offeredExercise } from '../../domain/catalog/catalog'
import codes from './codes.json'
import { draftRow, resolveRows, toSet } from './draft'
import form from './form.json'
import { scan } from './scan'

// Simulate a landscape camera view with the top of the sheet at the right.
function landscape() {
  const width = 792,
    height = 612
  const pixels = new Uint8Array(width * height).fill(220)
  function mark(x: number, y: number, w: number, h: number) {
    for (let i = 0; i < w; i++) {
      for (let j = 0; j < h; j++) pixels[(x - w / 2 + i) * width + width - 1 - (y - h / 2 + j)] = 20
    }
  }
  for (const x of [34, 578]) for (const y of [34, 758]) mark(x, y, 16, 16)
  return { image: { pixels, width, height }, mark }
}

describe('paper sheet reader', () => {
  it('ignores a page without the orientation marker, then detects an empty rotated log', () => {
    const { image, mark } = landscape()
    expect(scan(image)).toBeNull()
    mark(34, 55, 6, 6)
    const result = scan(image)
    expect(result?.rows).toEqual([])
    expect(result?.header).toMatchObject({ date: '', time: '', minutes: '', unit: '' })
  })

  it('reads optional weight only on v2 logs, even when an old title covers the boxes', () => {
    const { image, mark } = landscape()
    mark(34, 55, 6, 6)
    for (const x of [...form.body.whole, ...form.body.tenths]) mark(x, form.body.y, 2, 12)
    expect(scan(image)?.header.bodyWeight).toBe('')
    mark(578, 55, 6, 6)
    expect(scan(image)?.header.bodyWeight).toBe('111.1')
    const blank = landscape()
    blank.mark(34, 55, 6, 6)
    blank.mark(578, 55, 6, 6)
    expect(scan(blank.image)?.header.bodyWeight).toBe('')
  })

  it('keeps the printed row number and flags ambiguous boxes instead of guessing a side or unit', () => {
    const { image, mark } = landscape()
    mark(34, 55, 6, 6)
    for (const x of [...form.header.lb, ...form.header.kg]) mark(x, form.headerY, 6, 6)
    const y = form.firstY + (form.rowCount - 1) * form.step
    mark(form.rows.count[2]!, y, 2, 12)
    for (const x of [...form.rows.warmup, ...form.rows.left, ...form.rows.right]) mark(x, y, 6, 6)
    const result = scan(image)!
    expect(result.header.unit).toBe('')
    expect(result.rows).toMatchObject([
      { number: form.rowCount, count: '1', warmup: true, uncertain: ['side'] },
    ])
    expect(draftRow(result.rows[0]).side).toBe('')
  })

  it('uses fixed codes and resolves blank codes from the last edited selection, never across 00', () => {
    expect(new Set(codes).size).toBe(codes.length)
    for (const id of codes) expect(offeredExercise(id)).toBeDefined()
    const source = {
      number: 1,
      code: '02',
      load: '115',
      count: '8',
      warmup: false,
      left: false,
      right: false,
      rir: '0',
      pain: '',
      uncertain: [],
    }
    const first = draftRow(source)
    const repeat = draftRow({ ...source, code: '' }, true)
    const manual = draftRow({ ...source, code: '00' }, true)
    expect(first.exercise).toBe('bench-press')
    first.exercise = 'back-squat'
    const resolved = resolveRows([first, repeat, manual, repeat])
    expect(resolved.map((x) => x.ex?.id)).toEqual([
      'back-squat',
      'back-squat',
      undefined,
      undefined,
    ])
    expect(toSet(repeat, resolved[1]!.ex!)).toMatchObject({
      load: 115,
      reps: 8,
      rir: 0,
      painScore: null,
    })
  })
})
