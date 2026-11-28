/**
 * Original APEX anatomical figure (front and back), drawn for this app. Coordinates are a
 * 200 × 440 canvas per view. Paired shapes are drawn on the figure's right side (viewer's left)
 * and mirrored. The female figure is derived from the same drawing by a smooth, height-dependent
 * width warp (narrower shoulders and waist, wider hips) plus a few contour lines, so both stay
 * consistent and every region maps to the same muscle groups.
 */
import type { BodyRegionId } from '../../domain/body/muscleBalance'
import type { AreaGroupId } from '../../domain/resilience/groups'

export type Figure = 'male' | 'female'
export type View = 'front' | 'back'

export interface RegionShape {
  id: BodyRegionId
  d: string
  mirror?: boolean
  /** Fibre direction in degrees (0 = horizontal) for the striation texture. */
  fiber?: number
}

export interface NeutralShape {
  d: string
  mirror?: boolean
  fiber?: number
}

export interface ViewArt {
  /** Silhouette parts; mirrored parts carry `mirror`. */
  body: { d: string; mirror?: boolean }[]
  regions: RegionShape[]
  /** Muscles drawn for anatomy but not mapped to a training region (always neutral grey). */
  neutral: NeutralShape[]
  /** Fine anatomical contour lines (decorative). */
  details: { d: string; mirror?: boolean }[]
  /** Hair (female figure), drawn over the head in its own colour. */
  hair?: string
}

const HEAD = 'M100 10 C87 10 79 20 79 35 C79 47 84 56 91 61 C94 63 97 64 100 64 C103 64 106 63 109 61 C116 56 121 47 121 35 C121 20 113 10 100 10 Z'
const NECK = 'M90 56 C90 64 89 71 86 77 L114 77 C111 71 110 64 110 56 Z'
const EAR = 'M80.5 30 C76.5 29.5 75 34 75.6 39 C76.2 43.5 78.6 46 80.8 44.6 Z'
const TORSO =
  'M86 74 C80 80 70 83 60 86 C53 88 49 92 48 98 C50 112 55 124 59 138 C62 152 64 166 66 180 C67 192 69 202 70 210 C70 222 66 234 64 246 C62 258 64 268 70 274 L100 282 L130 274 C136 268 138 258 136 246 C134 234 130 222 130 210 C131 202 133 192 134 180 C136 166 138 152 141 138 C145 124 150 112 152 98 C151 92 147 88 140 86 C130 83 120 80 114 74 Z'
const ARM =
  'M58 86 C46 87 38 95 36 108 C34 122 33 138 32 154 C31 168 31 180 32 190 C30 208 27 230 25 250 C24 258 23 265 22 271 C18 279 16 291 19 301 C22 309 28 308 31 301 C32 292 32 283 31 275 C33 267 35 259 37 251 C41 233 43 213 44 196 C45 183 47 168 49 152 C51 137 53 122 56 108 Z'
const LEG =
  'M66 246 C59 268 57 292 59 316 C61 332 65 344 69 352 C66 368 64 384 66 398 C67 408 69 415 71 421 C68 426 66 431 67 435 C68 438 74 439 80 439 C86 439 92 438 93 435 C93 430 91 425 88 421 C88 409 90 396 89 384 C88 370 88 360 90 350 C92 334 96 312 98 292 L100 280 L82 272 Z'

/** Raw drawing (design coordinates). Heights are remapped to 8-head proportions below. */
const R = (id: BodyRegionId, d: string, fiber = 90, mirror = true): RegionShape => ({ id, d, fiber, mirror })
const N = (d: string, fiber = 90, mirror = true): NeutralShape => ({ d, fiber, mirror })
const FOREARM = 'M33 194 C29 210 27 230 26 248 C28 253 31 253 33 249 C36 233 40 213 43 198 C41 191 36 191 33 194 Z'

const DRAWING: Record<View, ViewArt> = {
  front: {
    body: [{ d: EAR, mirror: true }, { d: HEAD }, { d: NECK }, { d: ARM, mirror: true }, { d: LEG, mirror: true }, { d: TORSO }],
    regions: [
      R('upper-traps', 'M90 70 C86 77 76 82 62 86 C70 89 80 88 90 83 Z', 160),
      R('side-delts', 'M57 87 C46 88 38 96 36 108 C35 117 37 124 41 126 C41 114 45 101 52 92 Z', 100),
      R('front-delts', 'M61 88 C53 93 46 104 44 116 C45 124 49 129 55 128 C57 116 59 103 64 92 Z', 75),
      // Pectoralis major: clavicular and sternal heads.
      R('chest', 'M64 91 C74 88 87 89 99 93 L99 104 C88 106 74 108 63 106 C62 100 62 95 64 91 Z', 165),
      R('chest', 'M63 108 C74 110 88 108 99 106 L99 133 C90 141 75 142 65 135 C60 127 59 117 63 108 Z', 195),
      R('biceps', 'M44 128 C38 137 36 152 37 167 C38 178 41 186 45 188 C49 174 51 155 51 138 C50 131 47 127 44 128 Z', 92),
      R('biceps', 'M37 170 C35 177 35 185 37 191 C39 187 40 181 40 175 Z', 95),
      R('triceps', 'M37.5 126 C34.5 138 33.5 152 34.2 165 C34.8 170 35.6 174 36.6 176 C36.8 161 37.8 146 40 132 Z', 92),
      R('forearms', FOREARM, 100),
      // Rectus abdominis: four rows either side of the linea alba.
      R('abs', 'M88 145 C92 143 96 143 99 144 L99 160 C95 161 91 161 88 160 Z', 0),
      R('abs', 'M88 163 C92 162 96 162 99 163 L99 179 C95 180 91 180 88 179 Z', 0),
      R('abs', 'M88 182 C92 181 96 181 99 182 L99 198 C95 199 91 199 88 198 Z', 0),
      R('abs', 'M88 201 C92 200 96 200 99 201 L99 252 C96 258 92 256 89 246 Z', 0),
      R('abs', 'M67 150 C74 153 80 158 86 163 L86 246 C80 244 72 240 66 236 C66 214 66 182 67 150 Z', 60),
      // Quadriceps: vastus lateralis, rectus femoris, vastus medialis.
      R('quads', 'M64 258 C70 262 76 268 79 278 C80 300 80 322 78 342 C74 346 69 345 67 340 C61 320 59 292 64 258 Z', 95),
      R('quads', 'M79 266 C85 270 90 280 91 296 C91 314 88 330 84 340 C81 343 78 342 77 338 C78 320 78 298 77 282 C77 274 77 269 79 266 Z', 90),
      R('quads', 'M90 306 C95 314 97 326 94 338 C91 345 85 346 82 342 C86 334 89 322 90 306 Z', 70),
      R('adductors', 'M86 276 C92 278 97 284 99 292 L97 322 C93 314 89 298 86 276 Z', 75),
      R('calves', 'M71 362 C74 356 79 356 81 361 C82 376 80 392 78 408 C76 411 73 410 72 406 C70 392 69 376 71 362 Z', 92),
      R('calves', 'M81 360 C86 356 90 360 90 370 C91 384 89 396 85 404 C83 407 80 405 80 400 C81 388 81 372 81 360 Z', 88),
    ],
    neutral: [
      // Sternocleidomastoid.
      N('M86.5 50 C89 58 93 68 97.5 78 L94.5 78.5 C91 69 87.5 59 85 52 Z', 70),
      // Serratus anterior digitations and sartorius.
      N('M60 141 C63 141 67 143 69 147 C66 148 62 147 60 145 Z', 30),
      N('M61 151 C64 151 68 153 70 157 C67 158 63 157 61 155 Z', 30),
      N('M62 161 C65 161 69 163 71 167 C68 168 64 167 62 165 Z', 30),
      N('M67 254 C71 256 73 260 75 266 C80 286 86 312 93 342 C91 343 90 343 89 341 C83 314 76 290 70 270 C68 264 67 259 67 254 Z', 70),
    ],
    details: [
      // Sculpted face: brows, eyes, nose, mouth, chin.
      { d: 'M87.5 30.5 C90.5 28.6 94.5 28.6 97 30.4', mirror: true },
      { d: 'M89 35.2 C91 33.9 94 33.9 96 35.2 C94 36.2 91 36.2 89 35.2 Z', mirror: true },
      { d: 'M100 34 C99.4 38 98.6 42 98.2 45.2 C99.4 46.6 100.6 46.6 101.8 45.6' },
      { d: 'M95 52 C97.5 50.8 102.5 50.8 105 52 C102.5 53.6 97.5 53.6 95 52 Z' },
      { d: 'M96.5 58.5 C98.5 59.6 101.5 59.6 103.5 58.5' },
      { d: 'M70 84 C80 88 90 90 99 89', mirror: true },
      { d: 'M80 349 C76 344 76 337 80 333 C84 337 84 344 80 349 Z', mirror: true },
      { d: 'M20 293 L19 302 M23 295 L23 304 M26 294 L27 302', mirror: true },
      { d: 'M74 414 C76 418 78 420 81 421', mirror: true },
    ],
  },
  back: {
    body: [{ d: EAR, mirror: true }, { d: HEAD }, { d: NECK }, { d: ARM, mirror: true }, { d: LEG, mirror: true }, { d: TORSO }],
    regions: [
      R('upper-traps', 'M100 66 C93 73 82 80 62 87 C70 90 80 92 88 96 L100 104 L112 96 C120 92 130 90 138 87 C118 80 107 73 100 66 Z', 20, false),
      R('upper-back', 'M88 96 C80 98 72 104 70 110 C78 122 88 140 100 172 C112 140 122 122 130 110 C128 104 120 98 112 96 L100 104 Z', 35, false),
      R('upper-back', 'M62 108 C68 108 72 112 72 118 C70 126 66 132 62 134 C59 126 59 116 62 108 Z', 160),
      R('rear-delts', 'M57 87 C47 89 39 97 37 109 C42 115 51 116 58 110 C59 102 59 94 57 87 Z', 120),
      R('side-delts', 'M50 89 C43 92 38 99 37 108 C38 112 39 115 40 116 C40 106 44 97 50 89 Z', 100),
      R('lats', 'M62 128 C70 136 82 154 92 178 C90 192 84 204 76 211 C70 196 66 178 64 160 C63 148 62 138 62 128 Z', 125),
      R('triceps', 'M41 122 C36 132 34 148 35 164 C37 176 40 184 43 186 C44 170 45 150 45 134 C44 127 43 123 41 122 Z', 92),
      R('triceps', 'M46 128 C49 138 50 152 49 166 C48 176 46 184 44 188 C44 170 45 150 45 134 Z', 88),
      R('forearms', FOREARM, 80),
      R('lower-back', 'M92 176 C95 178 97 180 98 182 L98 236 C95 240 92 240 89 236 L89 186 Z', 90),
      R('glutes', 'M68 236 C74 232 82 232 88 236 C84 242 76 246 68 248 Z', 20),
      R('glutes', 'M66 248 C76 242 90 244 99 252 L99 286 C90 294 74 294 68 286 C63 274 63 258 66 248 Z', 35),
      R('hamstrings', 'M66 294 C72 297 78 299 82 300 C82 318 80 334 76 346 C72 349 68 347 67 342 C63 326 62 310 66 294 Z', 95),
      R('hamstrings', 'M82 300 C88 300 93 298 97 294 C97 312 94 330 89 343 C86 348 82 348 80 344 C82 330 83 314 82 300 Z', 85),
      R('adductors', 'M96 296 C98 300 99 306 99 312 L97 326 C95 318 95 306 96 296 Z', 80),
      R('calves', 'M69 358 C73 351 79 351 82.5 356 L82.5 393 C78 399 73 399 71 394 C67 384 67 370 69 358 Z', 95),
      R('calves', 'M82 356 C86 351 91 353 92 360 C93 374 91 388 87 396 C85 399 82 397 82 393 Z', 85),
      R('calves', 'M72 396 C74 400 78 402 82 402 C86 402 88 400 89 396 C88 404 86 410 84 414 L78 414 C76 410 73 404 72 396 Z', 90),
    ],
    neutral: [
      // Forearm/hand bridge and the iliotibial band.
      N('M64 300 C63 316 64 330 67 344 C66 345 65 345 64 344 C61 330 61 314 62 300 Z', 92),
    ],
    details: [
      { d: 'M100 104 L100 246' },
      { d: 'M69 288 C78 293 90 293 99 289', mirror: true },
      { d: 'M80 418 L80 432', mirror: true },
      { d: 'M20 293 L19 302 M23 295 L23 304 M26 294 L27 302', mirror: true },
    ],
  },
}

/** Tendon-area hot spots per view (figure's right side; mirrored unless central). */
export const FOCUS_POINTS: Record<View, { area: AreaGroupId; x: number; y: number; central?: boolean }[]> = {
  front: [
    { area: 'shoulder', x: 58, y: 100 },
    { area: 'elbow', x: 37, y: 192 },
    { area: 'wrist', x: 26, y: 262 },
    { area: 'hip', x: 66, y: 252 },
    { area: 'groin', x: 92, y: 282 },
    { area: 'knee', x: 80, y: 346 },
  ],
  back: [
    { area: 'shoulder', x: 52, y: 100 },
    { area: 'elbow', x: 38, y: 190 },
    { area: 'back', x: 100, y: 212, central: true },
    { area: 'hip', x: 76, y: 262 },
    { area: 'knee', x: 80, y: 350 },
    { area: 'achilles', x: 80, y: 418 },
  ],
}

// ── Proportions ─────────────────────────────────────────────────────────────────────────────
/** Design heights → 8-head proportions (chin, shoulders, chest, navel, crotch, knee, ankle, sole). */
const Y_MAP: [number, number][] = [
  [0, 0],
  [64, 62],
  [86, 80],
  [128, 114],
  [215, 170],
  [280, 226],
  [350, 322],
  [421, 418],
  [440, 436],
]

function lerpTable(table: readonly [number, number][], v: number, smooth: boolean): number {
  if (v <= table[0]![0]) return table[0]![1]
  for (let i = 1; i < table.length; i++) {
    const [a1, b1] = table[i]!
    const [a0, b0] = table[i - 1]!
    if (v <= a1) {
      const t = (v - a0) / (a1 - a0)
      const u = smooth ? t * t * (3 - 2 * t) : t
      return b0 + (b1 - b0) * u
    }
  }
  return table[table.length - 1]![1]
}

/** Female width profile by (remapped) height: narrower shoulders and waist, wider hips. */
const WARP: [number, number][] = [
  [0, 0.97],
  [62, 0.95],
  [80, 0.9],
  [115, 0.9],
  [160, 0.86],
  [200, 1.07],
  [235, 1.08],
  [290, 1.0],
  [440, 0.97],
]

export function femaleScale(y: number): number {
  return lerpTable(WARP, y, true)
}

export const toBase = (x: number, y: number): [number, number] => [x, lerpTable(Y_MAP, y, false)]
export const toFemale = (x: number, y: number): [number, number] => {
  const [bx, by] = toBase(x, y)
  return [100 + (bx - 100) * femaleScale(by), by]
}

/** Applies a point transform to an absolute path (M, L, C, Q, Z commands only). */
export function warpPath(d: string, fn: (x: number, y: number) => [number, number]): string {
  const tokens = d.match(/[MLCQZ]|-?\d*\.?\d+/g) ?? []
  const out: string[] = []
  let i = 0
  while (i < tokens.length) {
    const t = tokens[i]!
    if (/[MLCQZ]/.test(t)) {
      out.push(t)
      i++
      continue
    }
    const [nx, ny] = fn(Number(tokens[i]), Number(tokens[i + 1]))
    out.push(`${Math.round(nx * 100) / 100} ${Math.round(ny * 100) / 100}`)
    i += 2
  }
  return out.join(' ')
}

function mapView(v: ViewArt, fn: (x: number, y: number) => [number, number]): ViewArt {
  return {
    body: v.body.map((b) => ({ ...b, d: warpPath(b.d, fn) })),
    regions: v.regions.map((r) => ({ ...r, d: warpPath(r.d, fn) })),
    neutral: v.neutral.map((r) => ({ ...r, d: warpPath(r.d, fn) })),
    details: v.details.map((r) => ({ ...r, d: warpPath(r.d, fn) })),
    ...(v.hair ? { hair: warpPath(v.hair, fn) } : {}),
  }
}

/** Hair pulled back into a bun: a cap over the skull plus the bun, front and back. */
const HAIR_FRONT = 'M79 32 C79 17 88 8 100 8 C112 8 121 17 121 32 C118 26 113 21 106 20 C102 19 98 19 94 20 C87 21 82 26 79 32 Z M92 7 C92 1 108 1 108 7 C106 10 94 10 92 7 Z'
const HAIR_BACK = 'M79 34 C79 18 88 8 100 8 C112 8 121 18 121 34 C121 46 117 54 110 58 C106 60 94 60 90 58 C83 54 79 46 79 34 Z M90 9 C90 0 110 0 110 9 C108 14 92 14 90 9 Z'
const FEMALE_DETAILS: Record<View, { d: string; mirror?: boolean }[]> = {
  // A soft under-chest contour on the front; a waist-to-hip contour on the back. Modest by design.
  front: [{ d: 'M66 126 C72 138 86 142 98 134', mirror: true }],
  back: [{ d: 'M70 214 C68 226 66 236 66 246', mirror: true }],
}

export const MALE: Record<View, ViewArt> = {
  front: mapView(DRAWING.front, toBase),
  back: mapView(DRAWING.back, toBase),
}

export const FEMALE: Record<View, ViewArt> = {
  front: mapView({ ...DRAWING.front, hair: HAIR_FRONT, details: [...DRAWING.front.details, ...FEMALE_DETAILS.front] }, toFemale),
  back: mapView({ ...DRAWING.back, hair: HAIR_BACK, details: [...DRAWING.back.details, ...FEMALE_DETAILS.back] }, toFemale),
}

export function art(figure: Figure): Record<View, ViewArt> {
  return figure === 'female' ? FEMALE : MALE
}

export function focusPoint(figure: Figure, x: number, y: number): [number, number] {
  return figure === 'female' ? toFemale(x, y) : toBase(x, y)
}

/** Bounding box of a region's shapes in one view (both sides), for thumbnails. */
export function regionBox(figure: Figure, view: View, id: BodyRegionId): { x: number; y: number; w: number; h: number } | null {
  const shapes = art(figure)[view].regions.filter((r) => r.id === id)
  if (!shapes.length) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const r of shapes) {
    const nums = (r.d.match(/-?\d*\.?\d+/g) ?? []).map(Number)
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const xs = r.mirror ? [nums[i]!, 200 - nums[i]!] : [nums[i]!]
      for (const x of xs) {
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
      }
      minY = Math.min(minY, nums[i + 1]!)
      maxY = Math.max(maxY, nums[i + 1]!)
    }
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
}

/** The view where a region is most visible (front unless it only exists on the back). */
export function viewOf(figure: Figure, id: BodyRegionId): View {
  return art(figure).front.regions.some((r) => r.id === id) ? 'front' : 'back'
}
