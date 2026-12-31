import { describe, expect, it } from 'vitest'
import { readDigit } from './digits'

// Hand-drawn binary strokes, independent of the training data.
const rows = [
  '..###.. ...#... ..###.. ..####. ..#.... .###### ....#.. ####### ..###.. ..####.',
  '.#...#. ...#... .#...#. .#....# .#..... .#..... ...#... ......# .#...#. .#....#',
  '.#...#. ...#... #....#. ......# .#...#. .#..... ..#.... .....#. .#...#. #.....#',
  '#.....# ...#... .....#. .....#. #....#. .#..... .#..... ....#.. ..#.#.. #.....#',
  '#.....# ...#... ....#.. ...##.. #....#. .####.. .#.###. ....#.. ...#... .#...#.',
  '#.....# ...#... ...#... .....#. ####### .....#. .#....# ...#... ..#.#.. ..####.',
  '#.....# ...#... ..#.... ......# .....#. ......# #.....# ...#... .#...#. ....#..',
  '#....#. ...#... .#..... ......# .....#. ......# #.....# ..#.... #.....# ....#..',
  '.#...#. ...#... #...... .#...#. .....#. .#...#. .#...#. ..#.... .#...#. ...#...',
  '..###.. ...#... ####### ..###.. .....#. ..###.. ..###.. .#..... ..###.. ...#...',
]

describe('paper digit reader', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])(
    'identifies %i at different positions and scales',
    (digit) => {
      const stroke = rows.map((row) => row.split(' ')[digit]!)
      const small = Uint8Array.from(stroke.join(''), (p) => (p === '#' ? 255 : 0))
      const result = readDigit(small, 7, 10)
      expect(result.digit).toBe(digit)
      expect(result.confidence).toBeGreaterThan(0.5)
      expect(result.confidence).toBeLessThanOrEqual(1)

      const cell = new Uint8Array(28 * 36)
      for (let y = 0; y < 30; y++) {
        for (let x = 0; x < 21; x++)
          cell[(y + 4) * 28 + x + 2] = small[Math.floor(y / 3) * 7 + Math.floor(x / 3)]!
      }
      cell[27] = 255 // a speck near the edge should not widen the crop
      const larger = readDigit(cell, 28, 36)
      expect(larger.digit).toBe(digit)
      expect(larger.confidence).toBeCloseTo(result.confidence)
    },
  )

  it('does not assign confidence to blanks, specks or malformed cells', () => {
    const blank = new Uint8Array(30)
    expect(readDigit(blank, 5, 6).confidence).toBe(0)
    blank[15] = 255
    expect(readDigit(blank, 5, 6).confidence).toBe(0)
    expect(readDigit(blank, 7, 6).confidence).toBe(0)
  })
})
