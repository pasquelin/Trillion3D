import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { length3 } from '../../../../../../math/src/vector/vector.ts'
import { writeSplitDouble } from '../../../../../../math/src/float/splitDouble.ts'
import { wordViews } from '../../../../gpu/core/wordViews.ts'
import { BLADE_LOD_PIXELS, BLADE_SEED } from './seedWgsl.ts'
import { writeBladeSeed, type BladeSeedValues } from './seed.ts'
import {
  BLADE_SHADOW,
  BLADE_SHADOW_CACHED,
  BLADE_SHADOW_CELLS,
  BLADE_SHADOW_CHUNK,
  BLADE_SHADOW_DEMAND_SHIFT,
  BLADE_SHADOW_MOVING,
  BLADE_SHADOW_NONE,
  BLADE_SHADOW_RECORD_CLEARED,
  BLADE_SHADOW_RECORD_MOVING,
  BLADE_SHADOW_ROOM,
  BLADE_SHADOW_STILL,
  BLADE_SHADOW_WORD,
} from './shadowWgsl.ts'

/**
 * THE BLADES' SHADOWS ON THE PROCESSOR: what the host writes their uniforms from
 * (`writeBladeShadowSeed`, `writeBladeShadow`), and the TypeScript twin of their shader's maths
 * (`shadowWgsl.ts`), step for step: a test runs both on the same values.
 */

type Vec2 = [number, number]
type Vec3 = [number, number, number]

/** What the rings and the fade of the shadows' seeding read: endless, so no blade is thinned by
 *  the eye's distance. A float32 holds it and its logarithm stays finite.
 *  @internal */
export const BLADE_SHADOW_ENDLESS = 1e30

/**
 * The seeding's uniform of the shadows, written into `words` from the image's own (`values`,
 * `bladeSeedValues`): the same in every word — the lattice, the hashes, the ground, the heights,
 * the layers, the density, the undersides' flag — but the first ring's radius and the fade's start
 * and end, made endless (`BLADE_SHADOW_ENDLESS`): `bladeSeed` of a level-0 cell then keeps every
 * blade the ground grows whatever the eye, as the image keeps them within half the first ring.
 */
export function writeBladeShadowSeed(words: ArrayBuffer, values: BladeSeedValues) {
  writeBladeSeed(words, values)
  const { f } = wordViews(words),
    at = BLADE_SEED.at
  f[at.d0] = BLADE_SHADOW_ENDLESS
  f[at.start] = BLADE_SHADOW_ENDLESS
  f[at.end] = BLADE_SHADOW_ENDLESS
}

/** The seeding's values of the shadows (`writeBladeShadowSeed`) as the twin reads them, written
 *  into `into`.
 *  @internal */
export function bladeShadowSeedValues(values: BladeSeedValues, into: BladeSeedValues) {
  Object.assign(into, values)
  into.d0 = into.start = into.end = BLADE_SHADOW_ENDLESS
  return into
}

/** What the shadows' uniform is written from (`BLADE_SHADOW`). */
export interface BladeShadowValues {
  /** The eye in the world, in metres. */
  readonly eye: ArrayLike<number>
  readonly windLevel: number
  readonly lastLevel: number
  readonly reach: number
  readonly cached: boolean
  /** The shadow's distance in the world's metres, the world's scale in it. */
  readonly distance: number
  /** The wind the still pose leans under, x and z metres a second (`bladeShadowStillWind`). */
  readonly still: ArrayLike<number>
  /** The first level the push leaves still (none: -1, the default), and the world's box of the
   *  blades it bends from the eye, `[x0, z0, x1, z1]` (none: empty), between the heights `bentY`
   *  from the eye's (`BLADE_SHADOW`). */
  readonly pushLevel?: number
  readonly bent?: ArrayLike<number>
  readonly bentY?: ArrayLike<number>
  /** The box of the blades the push bends not held to steps, from the eye (none: empty): the
   *  pages it casts into are admitted to the moving pose first (`BLADE_SHADOW`'s `near`). */
  readonly near?: ArrayLike<number>
}

/** A box that bends no blade: empty. */
const NO_BENT = [1, 1, -1, -1],
  NO_BENT_Y = [0, 0]

/** The shadows' uniform written into `words` from `values`: the eye as a float and the float of
 *  what it leaves, the levels, the reach, the rooms, the flags, the distance and the still wind;
 *  and `turn`, the variety's casts in the view before this one (`BLADE_SHADOW`'s `turn`). */
export function writeBladeShadow(words: ArrayBuffer, values: BladeShadowValues, turn = 0) {
  const { f, i, u } = wordViews(words),
    at = BLADE_SHADOW.at
  for (let k = 0; k < 3; k++) writeSplitDouble(f, at.eyeHigh + k, at.eyeLow + k, values.eye[k]!)
  i[at.windLevel] = values.windLevel
  i[at.lastLevel] = values.lastLevel
  f[at.reach] = values.reach
  u[at.room] = BLADE_SHADOW_ROOM
  u[at.cells] = BLADE_SHADOW_CELLS
  u[at.flags] = values.cached ? BLADE_SHADOW_CACHED : 0
  f[at.distance] = values.distance
  f[at.still] = values.still[0]!
  f[at.still + 1] = values.still[1]!
  i[at.pushLevel] = values.pushLevel ?? -1
  const bent = values.bent ?? NO_BENT,
    bentY = values.bentY ?? NO_BENT_Y,
    near = values.near ?? NO_BENT
  for (let k = 0; k < 4; k++) {
    f[at.bent + k] = bent[k]!
    f[at.near + k] = near[k]!
  }
  f[at.bentY] = bentY[0]!
  f[at.bentY + 1] = bentY[1]!
  u[at.turn] = turn
}

/** `bladeShadowBent`'s twin: whether the box `bent` (`[x0, z0, x1, z1]` from the eye, between the
 *  heights `y` from the eye's) casts into the page `[lo, hi]` of the map `m` whose UV at the eye is
 *  `base`.
 *  @internal */
export function bladeShadowBent(
  m: ArrayLike<number>,
  base: ArrayLike<number>,
  lo: ArrayLike<number>,
  hi: ArrayLike<number>,
  bent: ArrayLike<number>,
  y: ArrayLike<number>,
) {
  if (bent[0]! > bent[2]! || bent[1]! > bent[3]!) return false
  const a = [Infinity, Infinity],
    b = [-Infinity, -Infinity]
  for (let k = 0; k < 8; k++) {
    const uv = bladeShadowMapOf(m, [
      k & 1 ? bent[2]! : bent[0]!,
      k & 2 ? y[1]! : y[0]!,
      k & 4 ? bent[3]! : bent[1]!,
    ])
    for (let c = 0; c < 2; c++) {
      a[c] = Math.min(a[c]!, base[c]! + uv[c]!)
      b[c] = Math.max(b[c]!, base[c]! + uv[c]!)
    }
  }
  return a[0]! <= hi[0]! && a[1]! <= hi[1]! && b[0]! >= lo[0]! && b[1]! >= lo[1]!
}

/** `bladeShadowPose`'s twin: the pose a page cleared in `slice` of a map of level `level` takes.
 *  @internal */
export function bladeShadowPose(
  slice: number,
  level: number,
  windLevel: number,
  lastLevel: number,
  uncached: boolean,
) {
  if (level > lastLevel) return BLADE_SHADOW_NONE
  const moving = level < windLevel
  if (slice !== 0) return !moving && !uncached ? BLADE_SHADOW_STILL : BLADE_SHADOW_NONE
  if (moving) return BLADE_SHADOW_MOVING
  return uncached ? BLADE_SHADOW_STILL : BLADE_SHADOW_NONE
}

/** @internal A map's view of the terrain about the eye (`BladeShadowSpace`). */
export interface BladeShadowSpace {
  base: Vec3
  ex: Vec3
  ey: Vec3
  ez: Vec3
  scale: number
}

/** `bladeShadowMapOf`'s twin: the UV and depth a world vector `v` moves by under the column-major
 *  `m`. */
const bladeShadowMapOf = (m: ArrayLike<number>, v: ArrayLike<number>): Vec3 => [
  m[0]! * v[0]! + m[4]! * v[1]! + m[8]! * v[2]!,
  m[1]! * v[0]! + m[5]! * v[1]! + m[9]! * v[2]!,
  m[2]! * v[0]! + m[6]! * v[1]! + m[10]! * v[2]!,
]

/** @internal `bladeShadowSpace`'s twin: the view of the map `m` shifted by `high + low`, the eye at
 *  `eyeHigh + eyeLow`, over the terrain's local axes `ax`, `ay`, `az`. */
export function bladeShadowSpace(
  m: ArrayLike<number>,
  high: ArrayLike<number>,
  low: ArrayLike<number>,
  eyeHigh: ArrayLike<number>,
  eyeLow: ArrayLike<number>,
  ax: ArrayLike<number>,
  ay: ArrayLike<number>,
  az: ArrayLike<number>,
): BladeShadowSpace {
  const eye = [0, 1, 2].map((k) => eyeHigh[k]! + high[k]! + (eyeLow[k]! + low[k]!))
  const at = bladeShadowMapOf(m, eye)
  return {
    base: [at[0] + m[12]!, at[1] + m[13]!, at[2] + m[14]!],
    ex: bladeShadowMapOf(m, ax),
    ey: bladeShadowMapOf(m, ay),
    ez: bladeShadowMapOf(m, az),
    scale: Math.max(length3(m[0]!, m[4]!, m[8]!), length3(m[1]!, m[5]!, m[9]!)),
  }
}

/** @internal `bladeShadowDet`'s twin. */
export const bladeShadowDet = (s: BladeShadowSpace) => s.ex[0] * s.ez[1] - s.ez[0] * s.ex[1]

/** `bladeShadowGroundAt`'s twin. */
function bladeShadowGroundAt(s: BladeShadowSpace, det: number, u: number, v: number, dy: number) {
  const rx = u - s.base[0] - s.ey[0] * dy,
    ry = v - s.base[1] - s.ey[1] * dy
  return [(s.ez[1] * rx - s.ez[0] * ry) / det, (s.ex[0] * ry - s.ex[1] * rx) / det] as Vec2
}

/** `bladeShadowSlab`'s twin: the box on the ground of the roots whose UV lies within `[lo, hi]`
 *  between the heights `y0` and `y1`, `[lo.x, lo.z, hi.x, hi.z]`.
 *  @internal */
export function bladeShadowSlab(
  s: BladeShadowSpace,
  det: number,
  lo: Vec2,
  hi: Vec2,
  y0: number,
  y1: number,
  eye: Vec3,
) {
  const a = [Infinity, Infinity],
    b = [-Infinity, -Infinity]
  for (let k = 0; k < 8; k++) {
    const p = bladeShadowGroundAt(
      s,
      det,
      k & 1 ? hi[0] : lo[0],
      k & 2 ? hi[1] : lo[1],
      (k & 4 ? y1 : y0) - eye[1],
    )
    for (let c = 0; c < 2; c++) {
      a[c] = Math.min(a[c]!, p[c]!)
      b[c] = Math.max(b[c]!, p[c]!)
    }
  }
  return [a[0]! + eye[0], a[1]! + eye[2], b[0]! + eye[0], b[1]! + eye[2]]
}

/** @internal The UV of the terrain's local point `p` in the view `s` about the eye `eye`. */
export function bladeShadowUv(s: BladeShadowSpace, p: ArrayLike<number>, eye: Vec3): Vec2 {
  const dx = p[0]! - eye[0],
    dy = p[1]! - eye[1],
    dz = p[2]! - eye[2]
  return [
    s.base[0] + s.ex[0] * dx + s.ey[0] * dy + s.ez[0] * dz,
    s.base[1] + s.ex[1] * dx + s.ey[1] * dy + s.ez[1] * dz,
  ]
}

/** `bladeShadowNear`'s twin: whether a root of the cell centred at `c`, `half` a side, between the
 *  heights `y`, may lie within `[lo, hi]`.
 *  @internal */
export function bladeShadowNear(
  s: BladeShadowSpace,
  c: Vec2,
  half: number,
  y: Vec2,
  eye: Vec3,
  lo: Vec2,
  hi: Vec2,
) {
  const uv = bladeShadowUv(s, [c[0], 0.5 * (y[0] + y[1]), c[1]], eye)
  for (let k = 0; k < 2; k++) {
    const e =
      (Math.abs(s.ex[k]!) + Math.abs(s.ez[k]!)) * half + Math.abs(s.ey[k]!) * (0.5 * (y[1] - y[0]))
    if (uv[k]! + e < lo[k]! || uv[k]! - e > hi[k]!) return false
  }
  return true
}

/** `bladeShadowCover`'s twin: whether the texel centre `p` lies in the triangle `a`, `b`, `c`, and
 *  its depth there; `[0, 0]` outside or for a triangle of no area.
 *  @internal */
export function bladeShadowCover(a: Vec3, b: Vec3, c: Vec3, p: Vec2): Vec2 {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  if (Math.abs(area) < 1e-12) return [0, 0]
  const w0 = ((b[0] - p[0]) * (c[1] - p[1]) - (b[1] - p[1]) * (c[0] - p[0])) / area,
    w1 = ((c[0] - p[0]) * (a[1] - p[1]) - (c[1] - p[1]) * (a[0] - p[0])) / area,
    w2 = 1 - w0 - w1
  if (Math.min(w0, w1, w2) < 0) return [0, 0]
  return [1, w0 * a[2] + w1 * b[2] + w2 * c[2]]
}

/** @internal `bladeShadowRows`'s twin. */
export const bladeShadowRows = (tall: number) =>
  tall >= BLADE_LOD_PIXELS[0] ? 6 : tall >= BLADE_LOD_PIXELS[1] ? 4 : 2

/** @internal `bladeShadowToLight`'s twin. */
export function bladeShadowToLight(d: ArrayLike<number>): Vec2 {
  const x = -d[0]!,
    z = -d[2]!,
    l = x * x + z * z
  return l > 1e-12 ? [x / Math.sqrt(l), z / Math.sqrt(l)] : [1, 0]
}

/** @internal `bladeShadowSpan`'s twin: the centres along the row at `y` the triangle may hold. */
export function bladeShadowSpan(a: Vec3, b: Vec3, c: Vec3, y: number): Vec2 {
  const s = Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
  if (s === 0) return [1, 0]
  const span: Vec2 = [-1e30, 1e30]
  const edges = [
    [b, c],
    [c, a],
    [a, b],
  ] as const
  for (const [p, q] of edges) {
    const k = -s * (q[1] - p[1]),
      m = s * ((q[0] - p[0]) * (y - p[1]) + (q[1] - p[1]) * p[0])
    if (k > 0) span[0] = Math.max(span[0], -m / k)
    else if (k < 0) span[1] = Math.min(span[1], -m / k)
    else if (m < 0) return [1, 0]
  }
  return span
}

/** The texels of a page `side` texels a side the triangle `a`, `b`, `c` covers by their centres,
 *  each `[x, y, depth]`, row by row along its span: what `bladeShadowTriangle` joins to the pool,
 *  read by the tests; and how many centres it tested (`tested`).
 *  @internal */
export function bladeShadowTexels(a: Vec3, b: Vec3, c: Vec3, side: number) {
  const out: Vec3[] & { tested?: number } = []
  const last = side - 1
  let tested = 0
  const y0 = clamp(Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5), 0, last + 1),
    y1 = clamp(Math.floor(Math.max(a[1], b[1], c[1]) - 0.5), -1, last)
  for (let y = y0; y <= y1; y++) {
    const span = bladeShadowSpan(a, b, c, y + 0.5)
    const x0 = clamp(Math.ceil(span[0] - 0.5), 0, last + 1),
      x1 = clamp(Math.floor(span[1] - 0.5), -1, last)
    for (let x = x0; x <= x1; x++) {
      tested++
      const [inside, depth] = bladeShadowCover(a, b, c, [x + 0.5, y + 0.5])
      if (inside) out.push([x, y, depth])
    }
  }
  out.tested = tested
  return out
}

/** `bladeShadowDrawnLayerWgsl`'s twin: the layer a page the blades are listed into is marked drawn in,
 *  0 the dynamic, 1 the static.
 *  @internal */
export const bladeShadowDrawnLayer = (pose: number, uncached: boolean) =>
  pose === BLADE_SHADOW_MOVING || uncached ? 0 : 1

/** `bladeShadowBoxCostWgsl`'s twin: the cells and the items the box `box` (`[x0, z0, x1, z1]`, the
 *  terrain's local metres) is listed in on a lattice of `cell` metres.
 *  @internal */
export function bladeShadowBoxCost(box: ArrayLike<number>, cell: number): [number, number] {
  const c0x = Math.floor(box[0]! / cell),
    c0z = Math.floor(box[1]! / cell),
    c1x = Math.floor(box[2]! / cell),
    c1z = Math.floor(box[3]! / cell)
  const nx = Math.floor((c1x - c0x) / BLADE_SHADOW_CHUNK) + 1,
    nz = Math.floor((c1z - c0z) / BLADE_SHADOW_CHUNK) + 1
  return [(c1x - c0x + 1) * (c1z - c0z + 1), nx * nz]
}

/** `bladeShadowDemandWgsl`'s twins: a demand's word (`BLADE_SHADOW_DEMAND_SHIFT`) read as its
 *  cells and items, and written from them.
 *  @internal */
export const bladeShadowDemandOf = (word: number): Vec2 => [
  word & ((1 << BLADE_SHADOW_DEMAND_SHIFT) - 1),
  word >>> BLADE_SHADOW_DEMAND_SHIFT,
]
/** @internal */
export const bladeShadowDemandWord = (cells: number, items: number) =>
  (cells | (items << BLADE_SHADOW_DEMAND_SHIFT)) >>> 0

/** `bladeShadowAdmittedWgsl`'s twin: whether a page asking to move, recorded `record` and costing
 *  `cost` (cells, items), takes the moving pose, under a room of `room` items and `cells` cells;
 *  `counters` the shader's, their demand's word (`BLADE_SHADOW_WORD.demand`) the moving pages'
 *  cells and items asked so far, its cost added where admitted — both or neither.
 *  @internal */
export function bladeShadowAdmitted(
  record: number,
  cost: readonly [number, number],
  counters: number[],
  room = BLADE_SHADOW_ROOM,
  cells = BLADE_SHADOW_CELLS,
) {
  if ((record & BLADE_SHADOW_RECORD_CLEARED) === 0)
    return (record & BLADE_SHADOW_RECORD_MOVING) !== 0
  if ((record & BLADE_SHADOW_RECORD_MOVING) !== 0) return true
  const shareCells = Math.floor(cells / 2),
    shareItems = Math.floor(room / 2)
  const [askedCells, askedItems] = bladeShadowDemandOf(counters[BLADE_SHADOW_WORD.demand]!)
  if (askedCells + cost[0] > shareCells || askedItems + cost[1] > shareItems) return false
  counters[BLADE_SHADOW_WORD.demand] = bladeShadowDemandWord(
    askedCells + cost[0],
    askedItems + cost[1],
  )
  return true
}
