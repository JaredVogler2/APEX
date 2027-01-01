import { layers } from './digits.weights'

const SIDE = 14

// Each row has one signed byte per input followed by the bias. No network or ML runtime.
const model = layers.map(({ scale, data }) =>
  Float32Array.from(atob(data), (c) => ((c.charCodeAt(0) << 24) >> 24) * scale),
)

// Stretch a tight crop onto a square grid by summing overlapping pixel areas. Keep
// narrow digits (especially a single downstroke) from stretching into a solid block.
function features(ink: Uint8Array, width: number, height: number) {
  // Dust or isolated camera noise can expand an otherwise tight crop to the whole cell.
  const neighbors = [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1]
  const clean = new Uint8Array(ink.length)
  let left = width
  let right = 0
  let top = height
  let bottom = 0
  let area = 0
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i]) continue
    const x = i % width
    const y = Math.floor(i / width)
    if (!neighbors.some((d) => d && ink[i + d] && Math.abs(((i + d) % width) - x) <= 1)) continue
    clean[i] = 1
    left = Math.min(left, x)
    right = Math.max(right, x + 1)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y + 1)
    area++
  }
  if (!area) return null

  const w = Math.max(right - left, 0.6 * (bottom - top))
  const origin = (left + right - w) / 2
  const dx = w / SIDE
  const dy = (bottom - top) / SIDE
  const pixels = new Float32Array(SIDE * SIDE)
  for (let row = 0; row < SIDE; row++) {
    const y0 = top + row * dy
    for (let col = 0; col < SIDE; col++) {
      const x0 = origin + col * dx
      let covered = 0
      for (let y = Math.floor(y0); y < y0 + dy; y++) {
        const overlap = Math.min(y0 + dy, y + 1) - Math.max(y0, y)
        for (let x = Math.max(left, Math.floor(x0)); x < Math.min(right, x0 + dx); x++) {
          if (clean[y * width + x])
            covered += overlap * (Math.min(x0 + dx, x + 1) - Math.max(x0, x))
        }
      }
      pixels[row * SIDE + col] = Math.sqrt((50 * covered) / area)
    }
  }
  return pixels
}

/** One isolated digit, in row-major order (255 = ink, 0 = background).
 * Confidence helps prioritize manual review. */
export function readDigit(
  ink: Uint8Array,
  width: number,
  height: number,
): { digit: number; confidence: number } {
  const input =
    Number.isInteger(width) &&
    width > 0 &&
    Number.isInteger(height) &&
    width * height === ink.length
      ? features(ink, width, height)
      : null
  if (!input) return { digit: 0, confidence: 0 }

  let values = input
  for (const weights of model) {
    const stride = values.length + 1
    const next = new Float32Array(weights.length / stride)
    for (let j = 0; j < next.length; j++) {
      const start = j * stride
      let sum = weights[start + values.length]!
      for (let i = 0; i < values.length; i++) sum += weights[start + i]! * Math.max(0, values[i]!)
      next[j] = sum
    }
    values = next
  }

  // Soften the output scores to highlight more ambiguous shapes for review.
  const best = Math.max(...values)
  let total = 0
  for (const score of values) total += Math.exp((score - best) / 2)
  return { digit: values.indexOf(best), confidence: 1 / total }
}
