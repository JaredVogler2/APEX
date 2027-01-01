// All template coordinates are PDF points from the upper left, independent of print scale.
export interface GrayImage {
  pixels: Uint8Array
  width: number
  height: number
}

interface Point {
  x: number
  y: number
}
interface Marker extends Point {
  size: number
}

export const scale = 2
const margin = 34
const spanX = 612 - 2 * margin
const spanY = 792 - 2 * margin

/** Find solid, roughly square connected components. Ignore text, lines and the page surround. */
function markers({ pixels, width, height }: GrayImage, threshold: number): Marker[] {
  const seen = new Uint8Array(pixels.length)
  const short = Math.min(width, height)
  const min = Math.max(7, short * 0.009)
  const max = short * 0.055
  const stack = new Int32Array(Math.ceil(max * max))
  const found: Marker[] = []
  const offsets = [-1, 1, width, -width]
  for (let i = 0; i < pixels.length; i++) {
    if (seen[i] || pixels[i]! > threshold) continue
    let n = 1,
      count = 0,
      xSum = 0,
      ySum = 0,
      value = 0
    let left = width,
      right = 0,
      top = height,
      bottom = 0
    stack[0] = i
    seen[i] = 1
    while (n) {
      const p = stack[--n]!
      const x = p % width,
        y = Math.floor(p / width)
      count++
      xSum += x
      ySum += y
      value += pixels[p]!
      left = Math.min(x, left)
      right = Math.max(x, right)
      top = Math.min(y, top)
      bottom = Math.max(y, bottom)
      for (const d of offsets) {
        const q = p + d
        if (pixels[q]! <= threshold && !seen[q] && n < stack.length) {
          seen[q] = 1
          stack[n++] = q
        }
      }
    }
    const w = right - left + 1,
      h = bottom - top + 1
    if (
      w < min ||
      h < min ||
      w > max ||
      h > max ||
      count < 0.55 * w * h ||
      w / h < 0.6 ||
      w / h > 1.67
    )
      continue
    const x = xSum / count,
      y = ySum / count,
      size = Math.sqrt(count)
    // Printed markers have a white moat on all sides.
    if (x < size || y < size || x >= width - size || y >= height - size) continue
    let light = 0
    for (let k = 0; k < 12; k++) {
      const angle = (k * Math.PI) / 6
      const sample =
        Math.round(x + 0.9 * size * Math.cos(angle)) +
        width * Math.round(y + 0.9 * size * Math.sin(angle))
      if (pixels[sample]! > value / count + 60) light++
    }
    if (light >= 10) found.push({ x, y, size })
  }
  return found.sort((a, b) => b.size - a.size).slice(0, 28)
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** Unit square → quadrilateral projective transform. Corrects a tilted camera, including rotations. */
function projection(a: Point, b: Point, c: Point, d: Point) {
  const dx = b.x - c.x,
    dy = b.y - c.y,
    ex = d.x - c.x,
    ey = d.y - c.y
  const sx = a.x - b.x + c.x - d.x,
    sy = a.y - b.y + c.y - d.y
  const det = dx * ey - ex * dy
  const g = (sx * ey - ex * sy) / det,
    h = (dx * sy - sx * dy) / det
  return (x: number, y: number) => {
    const u = (x - margin) / spanX,
      v = (y - margin) / spanY
    const r = 1 + g * u + h * v
    return {
      x: (a.x + u * (b.x - a.x + g * b.x) + v * (d.x - a.x + h * d.x)) / r,
      y: (a.y + u * (b.y - a.y + g * b.y) + v * (d.y - a.y + h * d.y)) / r,
    }
  }
}

function locate(image: GrayImage, candidates: Marker[]) {
  const { pixels, width } = image
  const matches = (a: Marker, b: Marker, span: number) => {
    const ratio = (distance(a, b) * 16) / (span * Math.sqrt(a.size * b.size))
    return ratio > 0.76 && ratio < 1.3
  }
  for (const a of candidates) {
    for (const b of candidates) {
      if (!matches(a, b, spanX)) continue
      for (const d of candidates) {
        if (!matches(a, d, spanY)) continue
        const cross = (b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x)
        if (cross < 0.85 * distance(a, b) * distance(a, d)) continue
        for (const c of candidates) {
          if (!matches(b, c, spanY) || !matches(d, c, spanX) || distance(a, c) < distance(a, d))
            continue
          const map = projection(a, b, c, d)
          // Both versions have a mark below the upper left corner and none above the lower right.
          const sample = (x: number, y: number) => {
            const p = map(x, y)
            return pixels[Math.round(p.x) + width * Math.round(p.y)]!
          }
          const light = sample(34, 47)
          if (
            light - sample(34, 55) > 55 &&
            light - sample(34, 34) > 55 &&
            sample(578, 737) - sample(578, 758) > 55
          )
            return map
        }
      }
    }
  }
  return null
}

export function align(image: GrayImage): GrayImage | null {
  if (Math.min(image.width, image.height) < 400) return null
  const map = locate(image, markers(image, 128)) ?? locate(image, markers(image, 75))
  if (!map) return null
  const width = 612 * scale,
    height = 792 * scale
  const pixels = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = map((x + 0.5) / scale, (y + 0.5) / scale)
      const xx = Math.round(p.x),
        yy = Math.round(p.y)
      pixels[y * width + x] =
        xx < 0 || xx >= image.width ? 255 : (image.pixels[yy * image.width + xx] ?? 255)
    }
  }
  return { pixels, width, height }
}
