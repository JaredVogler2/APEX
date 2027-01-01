import { isLocalDate } from '../../domain/time/time'
import { align, scale, type GrayImage } from './align'
import { readDigit } from './digits'
import form from './form.json'

/** Ignore pale guides and use the local paper brightness to tolerate uneven lighting. */
function cell(page: GrayImage, x: number, y: number, check = false) {
  const w = ((check ? form.checkSize : form.width) - 2) * scale
  const h = ((check ? form.checkSize : form.height) - 2) * scale
  const ink = new Uint8Array(w * h)
  let white = 0
  for (let i = 0; i < h; i++) {
    const offset = (scale * y - h / 2 + i) * page.width + scale * x - w / 2
    ink.set(page.pixels.subarray(offset, offset + w), i * w)
  }
  for (const p of ink) white = Math.max(white, p)
  let area = 0
  for (const [i, p] of ink.entries()) {
    const dark = p < white * 0.68
    ink[i] = dark ? 255 : 0
    if (dark) area++
  }
  if (area < ink.length * (check ? 0.055 : 0.018)) return null
  return check ? { digit: 1, confidence: 1 } : readDigit(ink, w, h)
}

function line(page: GrayImage, y: number) {
  const uncertain: string[] = []
  const digits = (name: string, xs: number[]) => {
    const cells = xs.map((x) => cell(page, x, y))
    const result = cells
      .map((c) => c?.digit ?? ' ')
      .join('')
      .trim()
    if (cells.some((c) => c && c.confidence < 0.9) || result.includes(' ')) uncertain.push(name)
    return result.replaceAll(' ', '')
  }
  const mark = (xs: number[]) => !!cell(page, xs[0]!, y, true)
  return { digits, mark, uncertain }
}

function readHeader(page: GrayImage) {
  const { digits, mark, uncertain } = line(page, form.headerY)
  // The small upper-right mark distinguishes v2 from older logs, where the
  // workout name occupied this area. Never classify the old title as a weight.
  let bodyWeight = ''
  if (cell(page, 578, 55, true)) {
    const body = line(page, form.body.y)
    const whole = body.digits('body weight', form.body.whole)
    const fraction = body.digits('body weight', form.body.tenths)
    bodyWeight = fraction ? (whole || '0') + '.' + fraction : whole
    if (body.uncertain.length) uncertain.push('body weight')
  }
  const f = form.header
  const date = digits('date', f.date).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3')
  const time = digits('time', f.time).replace(/^(\d{2})(\d{2})$/, '$1:$2')
  const lb = mark(f.lb),
    kg = mark(f.kg)
  return {
    date: isLocalDate(date) ? date : '',
    time: /^([01]\d|2[0-3]):[0-5]\d$/.test(time) ? time : '',
    minutes: digits('minutes', f.minutes),
    bodyWeight,
    unit: lb === kg ? '' : lb ? 'lb' : 'kg',
    uncertain,
  }
}

function readRows(page: GrayImage) {
  const rows = []
  const f = form.rows
  for (let i = 0; i < form.rowCount; i++) {
    const { digits, mark, uncertain } = line(page, form.firstY + i * form.step)
    const code = digits('code', f.code)
    const whole = digits('weight', f.load)
    const tenths = digits('tenths', f.tenths)
    const count = digits('reps or seconds', f.count)
    const rir = digits('RIR', f.rir)
    const pain = digits('pain', f.pain)
    const warmup = mark(f.warmup),
      left = mark(f.left),
      right = mark(f.right)
    if (!code && !whole && !tenths && !count && !rir && !pain && !warmup && !left && !right)
      continue
    if (code.length === 1) uncertain.push('exercise code')
    if (left && right) uncertain.push('side')
    rows.push({
      number: i + 1,
      code,
      load: tenths ? (whole || '0') + '.' + tenths : whole,
      count,
      rir,
      pain,
      warmup,
      left,
      right,
      uncertain,
    })
  }
  return rows
}

export function scan(image: GrayImage) {
  const page = align(image)
  if (!page) return null
  return { page, header: readHeader(page), rows: readRows(page) }
}
export type Scan = ReturnType<typeof scan>
