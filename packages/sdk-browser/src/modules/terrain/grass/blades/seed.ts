import { fnv1a } from '../../../../../../math/src/scalar/textHash.ts'
import {
  clamp,
  lerp,
  saturate,
  smoothstep as smooth,
} from '../../../../../../math/src/scalar/reals.ts'
import { length3 } from '../../../../../../math/src/vector/vector.ts'
import type { CheckedBlades } from '../grassOptions.ts'
import {
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE,
  groundAt,
  groundBlockMax,
  type GroundTexels,
} from './groundClipmapWgsl.ts'
import {
  BLADE_ALBEDO,
  BLADE_DRY_PATCH,
  BLADE_HEIGHT_LAYER,
  BLADE_LOD_PIXELS,
  BLADE_MAX_RINGS,
  BLADE_MIN_PIXELS,
  BLADE_NONE,
  BLADE_PYRAMID,
  BLADE_SALT,
  BLADE_SEED,
  BLADE_TILE,
  BLADE_TINT_DEPTH,
  GROUND_HEIGHT_WEIGHT,
} from './seedWgsl.ts'

/**
 * THE SEEDING ON THE PROCESSOR: what the host writes the seeding's uniform from
 * (`bladeSeedValues`, `writeBladeSeed`), and the TypeScript twin of its shader (`seedWgsl.ts`), step
 * for step, in the same order of operations: a test runs both on the same values.
 */

/** The projected spacing of the blades, in pixels, past which the rings thin them: the first
 *  ring's radius `d0` is the distance where the lattice's cells shrink to it. */
export const BLADE_SPACING_PIXELS = 2.5
/** The most a ring's radius may hold of its tiles' side, `d0 / (BLADE_TILE · cell)`: what bounds
 *  the cells a ring holds, a narrow view thinning sooner. */
export const BLADE_RING_TILES = 40
/** The room of each range, in blades, nearest first. */
export const BLADE_RANGE_ROOM = [1 << 16, 1 << 17, 1 << 18] as const
/** Blades the records hold, the three ranges' room. */
export const BLADE_RECORDS = BLADE_RANGE_ROOM[0] + BLADE_RANGE_ROOM[1] + BLADE_RANGE_ROOM[2]

type Vec2 = [number, number]
type Vec3 = [number, number, number]
type Vec4 = [number, number, number, number]

/** The seeding's uniform by its members, as the shader runner builds a structure: what
 *  `writeBladeSeed` writes and the twin reads. */
export interface BladeSeedValues {
  localToClip: number[]
  planes: Vec4[]
  eye: Vec3
  lift: number
  forward: Vec3
  focal: number
  rootColor: Vec3
  near: number
  bladeHeight: Vec2
  bladeWidth: Vec2
  ground: Vec2
  allowed: Vec2
  cell: number
  d0: number
  start: number
  end: number
  densityScale: number
  clumpSize: number
  clumping: number
  variationScale: number
  variationAmount: number
  dryness: number
  drynessVariation: number
  seed: number
  width: number
  height: number
  rings: number
  tileSide: number
  flags: number
  ranges: Vec4
  ringOrigin: Vec4[]
}

/** What a view gives the seeding at an image: the eye in the terrain's local metres and its height
 *  over the ground under it (`lift`); the terrain's local metres relative to the eye to clip space,
 *  column-major (`localToClip`, reverse-Z, depth from 0 far to 1 near); the view's forward there, its
 *  focal length in pixels at a unit depth, its near plane and its size in pixels; whether the depth
 *  pyramid is this image's (`pyramid`) and the surfaces' base colour drawn (`albedo`). */
export interface BladeSeedView {
  readonly eye: readonly [number, number, number]
  readonly lift: number
  readonly localToClip: ArrayLike<number>
  readonly forward: readonly [number, number, number]
  readonly focal: number
  readonly near: number
  readonly width: number
  readonly height: number
  readonly pyramid: boolean
  readonly albedo: boolean
}

/** The seed of a variety: its grass's name and its rank among the grass's varieties. */
export const bladeSeedOf = (grass: string, rank: number) => fnv1a(`${grass}#${rank}`) | 0

/** The planes of the frustum of `m` (column-major, reverse-Z: `0 ≤ z ≤ w`), inward, unit: left,
 *  right, bottom, top, near, far; a plane of no normal — an infinite far — holds every point. */
export function bladeFrustumPlanes(m: ArrayLike<number>): Vec4[] {
  const row = (r: number): Vec4 => [m[r]!, m[4 + r]!, m[8 + r]!, m[12 + r]!]
  const x = row(0),
    y = row(1),
    z = row(2),
    w = row(3)
  const plane = (a: Vec4, sign: number): Vec4 => {
    const p = a.map((v, i) => w[i]! + sign * v) as Vec4
    return unit(p)
  }
  return [plane(x, 1), plane(x, -1), plane(y, 1), plane(y, -1), plane(z, -1), unit(z)]
}

function unit(p: Vec4): Vec4 {
  const length = length3(p[0], p[1], p[2])
  return length < 1e-12 ? [0, 0, 0, 1] : (p.map((v) => v / length) as Vec4)
}

/**
 * The seeding's uniform for `variety` on a view (`BladeSeedView`): the lattice's cell from its
 * density, the first ring's radius where the cells shrink to `BLADE_SPACING_PIXELS` (no further
 * than `BLADE_RING_TILES` tiles), the rings to reach its end — `BLADE_MAX_RINGS` at most —, the tiles a side that hold a ring and each ring's first cell
 * about the eye; `densityScale` the world's density factor where the variety follows it, read
 * at each image; `ground` the terrain's lowest and highest heights. None where no blade can grow.
 */
export function bladeSeedValues(
  variety: CheckedBlades,
  densityScale: number,
  seed: number,
  view: BladeSeedView,
  ground: readonly [number, number],
): BladeSeedValues | undefined {
  const { blades, density, endCullDistance: end } = variety
  if (!(density > 0 && densityScale > 0 && end > 0 && blades.height[1] > 0 && view.focal > 0))
    return undefined
  const cell = 10 / Math.sqrt(density)
  const d0 =
    BLADE_TILE * cell * Math.min(view.focal / (BLADE_TILE * BLADE_SPACING_PIXELS), BLADE_RING_TILES)
  // Past the last ring no blade is sown: `d0 · 2^15`, hundreds of kilometres at the least density.
  const top = clamp(Math.ceil(Math.log2(end / d0)), 0, BLADE_MAX_RINGS - 1)
  const half = Math.ceil(d0 / (BLADE_TILE * cell) + 1.25 / BLADE_TILE),
    ringOrigin: Vec4[] = []
  for (let k = 0; k < BLADE_MAX_RINGS; k++) {
    const tile = BLADE_TILE * cell * 2 ** k
    ringOrigin.push([
      BLADE_TILE * (Math.floor(view.eye[0] / tile) - half),
      BLADE_TILE * (Math.floor(view.eye[2] / tile) - half),
      0,
      0,
    ])
  }
  const [h0, h1] = blades.height
  const flags =
    (view.pyramid ? BLADE_PYRAMID : 0) |
    (blades.heightLayer !== null ? BLADE_HEIGHT_LAYER : 0) |
    (view.albedo ? BLADE_ALBEDO : 0)
  return {
    localToClip: Array.from(view.localToClip),
    planes: bladeFrustumPlanes(view.localToClip),
    eye: [...view.eye],
    lift: Math.max(0, view.lift),
    forward: [...view.forward],
    focal: view.focal,
    rootColor: [...blades.rootColor],
    near: view.near,
    bladeHeight: [h0, h1],
    bladeWidth: [...blades.width],
    ground: [...ground],
    allowed: [...variety.allowedDensityRange],
    cell,
    d0,
    start: variety.startCullDistance,
    end,
    densityScale,
    clumpSize: Math.max(1.5 * (h0 + h1), 4 * cell),
    clumping: blades.clumping,
    variationScale: blades.heightVariation.scale,
    variationAmount: blades.heightVariation.amount,
    dryness: blades.dryness,
    drynessVariation: blades.drynessVariation,
    seed,
    width: view.width,
    height: view.height,
    rings: top + 1,
    tileSide: 2 * half + 1,
    flags,
    ranges: [BLADE_RANGE_ROOM[0], BLADE_RANGE_ROOM[0] + BLADE_RANGE_ROOM[1], BLADE_RECORDS, 0],
    ringOrigin,
  }
}

/** The first pass's threads, a tile of every ring: fixed by the rings alone, whatever the eye. */
export const bladeTileThreads = (uni: BladeSeedValues) => uni.rings * uni.tileSide ** 2

/** `uni` written into the uniform's words `words` (`BLADE_SEED.words` of them). */
export function writeBladeSeed(words: ArrayBuffer, uni: BladeSeedValues) {
  const f = new Float32Array(words),
    i = new Int32Array(words),
    u = new Uint32Array(words),
    at = BLADE_SEED.at
  f.set(uni.localToClip, at.localToClip)
  uni.planes.forEach((plane, k) => f.set(plane, at.planes + 4 * k))
  f.set(uni.eye, at.eye)
  f[at.lift] = uni.lift
  f.set(uni.forward, at.forward)
  f[at.focal] = uni.focal
  f.set(uni.rootColor, at.rootColor)
  f[at.near] = uni.near
  f.set(uni.bladeHeight, at.bladeHeight)
  f.set(uni.bladeWidth, at.bladeWidth)
  f.set(uni.ground, at.ground)
  f.set(uni.allowed, at.allowed)
  for (const name of [
    'cell',
    'd0',
    'start',
    'end',
    'densityScale',
    'clumpSize',
    'clumping',
    'variationScale',
    'variationAmount',
    'dryness',
    'drynessVariation',
  ] as const)
    f[at[name]] = uni[name]
  i[at.seed] = uni.seed
  for (const name of ['width', 'height', 'rings', 'tileSide', 'flags'] as const)
    u[at[name]] = uni[name]
  u.set(uni.ranges, at.ranges)
  uni.ringOrigin.forEach((origin, k) => i.set(origin, at.ringOrigin + 4 * k))
}

// ---- The twin of `seedWgsl.ts` ----

/** `rand4dPcg32`'s twin: four 32-bit words of a 4D integer point. */
export function rand4dPcg32(p: readonly number[]) {
  const v = p.map((c) => (Math.imul(c >>> 0, 1664525) + 1013904223) >>> 0)
  const round = () => {
    v[0] = (v[0]! + Math.imul(v[1]!, v[3]!)) >>> 0
    v[1] = (v[1]! + Math.imul(v[2]!, v[0]!)) >>> 0
    v[2] = (v[2]! + Math.imul(v[0]!, v[1]!)) >>> 0
    v[3] = (v[3]! + Math.imul(v[1]!, v[2]!)) >>> 0
  }
  round()
  for (let k = 0; k < 4; k++) v[k] = (v[k]! ^ (v[k]! >>> 16)) >>> 0
  round()
  return v
}

/** WGSL's `smoothstep`. */
const smoothstep = (e0: number, e1: number, x: number) => smooth(saturate((x - e0) / (e1 - e0)))

export const bladeHash = (uni: BladeSeedValues, x: number, z: number, salt: number) =>
  rand4dPcg32([x, z, salt, uni.seed])
export const bladeUnit = (w: number) => (w >>> 8) * (1 / 16777216)

export const ringCentre = (uni: BladeSeedValues, c: number, k: number) =>
  (c + 0.5) * (uni.cell * 2 ** k)
export function ringDistance(uni: BladeSeedValues, x: number, z: number) {
  const dx = x - uni.eye[0],
    dz = z - uni.eye[2]
  return Math.sqrt(dx * dx + dz * dz + uni.lift * uni.lift)
}
export const ringRadius = (uni: BladeSeedValues, k: number) => uni.d0 * 2 ** k

/** `bladeLeaf`'s twin. */
export function bladeLeaf(uni: BladeSeedValues, x: number, z: number, k: number) {
  if (
    k > 0 &&
    ringDistance(uni, ringCentre(uni, x, k), ringCentre(uni, z, k)) < ringRadius(uni, k - 1)
  )
    return false
  let ax = x,
    az = z
  for (let m = k + 1; m <= uni.rings; m++) {
    ax >>= 1
    az >>= 1
    if (ringDistance(uni, ringCentre(uni, ax, m), ringCentre(uni, az, m)) >= ringRadius(uni, m - 1))
      return false
  }
  return true
}

/** `bladeChild`'s twin. */
export function bladeChild(uni: BladeSeedValues, x: number, z: number, k: number): Vec2 {
  const h = bladeHash(uni, x, z, k)[0]!
  return [h >>> 31, (h >>> 30) & 1]
}

/** `bladeCell`'s twin: the level-0 cell cell `(x, z)` of level `k` carries. */
export function bladeCell(uni: BladeSeedValues, x: number, z: number, k: number): Vec2 {
  let bx = x,
    bz = z
  for (let m = k; m > 0; m--) {
    const [cx, cz] = bladeChild(uni, bx, bz, m)
    bx = bx * 2 + cx
    bz = bz * 2 + cz
  }
  return [bx, bz]
}

/** `bladeCarried`'s twin. */
export function bladeCarried(uni: BladeSeedValues, x: number, z: number, k: number) {
  const [cx, cz] = bladeChild(uni, x >> 1, z >> 1, k + 1)
  return cx === (x & 1) && cz === (z & 1)
}

/** `bladeThinKeeps`'s twin. */
export function bladeThinKeeps(
  uni: BladeSeedValues,
  d: number,
  k: number,
  carried: boolean,
  u: number,
) {
  const t = clamp(Math.log2(d / uni.d0) + 1, k, k + 1)
  return carried || u >= t - k
}

/** `bladeFade`'s twin. */
export function bladeFade(uni: BladeSeedValues, d: number) {
  if (d >= uni.end) return 1
  if (uni.start >= uni.end) return 0
  return smoothstep(uni.start, uni.end, d)
}

/** `bladeCullKeeps`'s twin. */
export const bladeCullKeeps = (uni: BladeSeedValues, d: number, u: number) =>
  d < uni.end && u < 1 - bladeFade(uni, d)

/** `bladeNoise`'s twin. */
export function bladeNoise(uni: BladeSeedValues, px: number, pz: number, salt: number) {
  const ix = Math.floor(px),
    iz = Math.floor(pz)
  const fx = px - Math.floor(px),
    fz = pz - Math.floor(pz)
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
    uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10)
  const value = (x: number, z: number) => bladeUnit(bladeHash(uni, x, z, salt)[0]!)
  return lerp(
    lerp(value(ix, iz), value(ix + 1, iz), ux),
    lerp(value(ix, iz + 1), value(ix + 1, iz + 1), ux),
    uz,
  )
}

/** `bladeClump`'s twin. */
export function bladeClump(uni: BladeSeedValues, px: number, pz: number): Vec2 {
  const qx = px / uni.clumpSize,
    qz = pz / uni.clumpSize,
    ix = Math.floor(qx),
    iz = Math.floor(qz)
  let best: Vec2 = [ix, iz],
    near = 1e30
  for (let y = -1; y <= 1; y++)
    for (let x = -1; x <= 1; x++) {
      const nx = ix + x,
        nz = iz + y,
        w = bladeHash(uni, nx, nz, BLADE_SALT.clump)
      const ox = nx + bladeUnit(w[0]!) - qx,
        oz = nz + bladeUnit(w[1]!) - qz,
        d = ox * ox + oz * oz
      if (d < near) {
        near = d
        best = [nx, nz]
      }
    }
  return best
}

/** The ground the twin reads: a clipmap's texels, its origins and the terrain's grid
 *  (`groundAt`). */
export interface GroundRead {
  readonly texels: GroundTexels
  readonly origins: ArrayLike<number>
  readonly grid: { readonly quad: number; readonly samplesX: number; readonly samplesZ: number }
}

/** `groundHeightWeight`'s twin. */
export function groundHeightWeight(ground: GroundRead, x: number, z: number, level: number) {
  if (level < 0) return 0
  const s = ground.grid.quad * 2 ** level,
    tx = x / s,
    tz = z / s,
    u = Math.floor(tx),
    v = Math.floor(tz),
    fx = tx - u,
    fz = tz - v,
    m = GROUND_CLIPMAP_SIDE - 1
  const at = (a: number, b: number) =>
    ground.texels.words[
      4 * ((level * GROUND_CLIPMAP_SIDE + (b & m)) * GROUND_CLIPMAP_SIDE + (a & m)) +
        GROUND_HEIGHT_WEIGHT
    ]! / 255
  return lerp(lerp(at(u, v), at(u + 1, v), fx), lerp(at(u, v + 1), at(u + 1, v + 1), fx), fz)
}

/** A blade as `bladeSeed` answers it. */
export interface BladeSeed {
  kept: boolean
  root: Vec3
  height: number
  width: number
  distance: number
  widen: number
  packed: number
}

/** `bladeSeed`'s twin: the blade of leaf `(x, z)` of level `k`. */
export function bladeSeed(
  uni: BladeSeedValues,
  ground: GroundRead,
  x: number,
  z: number,
  k: number,
): BladeSeed {
  const s: BladeSeed = {
    kept: false,
    root: [0, 0, 0],
    height: 0,
    width: 0,
    distance: 0,
    widen: 0,
    packed: 0,
  }
  const [bx, bz] = bladeCell(uni, x, z, k)
  const a = bladeHash(uni, bx, bz, BLADE_SALT.place)
  const px = (bx + bladeUnit(a[0]!)) * uni.cell,
    pz = (bz + bladeUnit(a[1]!)) * uni.cell
  const d = ringDistance(uni, px, pz)
  s.distance = d
  if (!bladeThinKeeps(uni, d, k, bladeCarried(uni, x, z, k), bladeUnit(a[3]!))) return s
  const e = bladeHash(uni, bx, bz, BLADE_SALT.look)
  if (!bladeCullKeeps(uni, d, bladeUnit(e[0]!))) return s
  const g = groundAt(ground.texels, ground.origins, ground.grid, px, pz)
  if (g.hole || !(g.weight > uni.allowed[0] && g.weight <= uni.allowed[1])) return s
  if (bladeUnit(a[2]!) >= g.weight * uni.densityScale) return s
  const [cx, cz] = bladeClump(uni, px, pz)
  const clump = bladeHash(uni, cx, cz, BLADE_SALT.clumpLook)
  const share = uni.clumping
  let h = lerp(
    uni.bladeHeight[0],
    uni.bladeHeight[1],
    lerp(bladeUnit(e[2]!), bladeUnit(clump[0]!), share),
  )
  if (uni.variationScale > 0)
    h =
      h *
      (1 -
        uni.variationAmount *
          bladeNoise(uni, px / uni.variationScale, pz / uni.variationScale, BLADE_SALT.swell))
  if (uni.flags & BLADE_HEIGHT_LAYER) h = h * groundHeightWeight(ground, px, pz, g.level)
  const hq = Math.trunc(saturate(h / uni.bladeHeight[1]) * 255 + 0.5)
  if (hq === 0) return s
  const f = bladeHash(uni, bx, bz, BLADE_SALT.shape)
  const wq = f[0]! >>> 28
  const turn = bladeUnit(clump[1]!) + (bladeUnit(f[1]!) - 0.5) * (1 - share)
  const yaw = Math.trunc((turn - Math.floor(turn)) * 256) & 255
  const tone = Math.trunc(lerp(bladeUnit(f[2]!), bladeUnit(clump[2]!), share) * 255 + 0.5)
  const patch = 1 / BLADE_DRY_PATCH
  const dry = saturate(
    uni.dryness +
      uni.drynessVariation * (2 * bladeNoise(uni, px * patch, pz * patch, BLADE_SALT.dry) - 1),
  )
  const dq = Math.trunc(dry * 15 + 0.5)
  s.kept = true
  s.root = [px, g.height, pz]
  s.height = (hq / 255) * uni.bladeHeight[1]
  s.width = lerp(uni.bladeWidth[0], uni.bladeWidth[1], wq / 15)
  s.widen = bladeUnit(e[1]!)
  s.packed = (hq | (yaw << 8) | (wq << 16) | (dq << 20) | (tone << 24)) >>> 0
  return s
}

/** A point of the terrain's local metres in clip space (`bladeClip`). */
export function bladeClip(uni: BladeSeedValues, p: readonly number[]): Vec4 {
  const m = uni.localToClip,
    r = [p[0]! - uni.eye[0], p[1]! - uni.eye[1], p[2]! - uni.eye[2], 1]
  return [0, 1, 2, 3].map(
    (row) => m[row]! * r[0]! + m[4 + row]! * r[1]! + m[8 + row]! * r[2]! + m[12 + row]! * r[3]!,
  ) as Vec4
}

/** `bladeBoxOutside`'s twin. */
export function bladeBoxOutside(
  uni: BladeSeedValues,
  lo: readonly number[],
  hi: readonly number[],
) {
  const a = [0, 1, 2].map((i) => lo[i]! - uni.eye[i]!),
    b = [0, 1, 2].map((i) => hi[i]! - uni.eye[i]!)
  for (const n of uni.planes) {
    const p = [0, 1, 2].map((i) => (n[i]! >= 0 ? b[i]! : a[i]!))
    if (n[0] * p[0]! + n[1] * p[1]! + n[2] * p[2]! + n[3] < 0) return true
  }
  return false
}

/** What the pyramid answers of a pixel rectangle (inclusive, `x0, y0, x1, y1`) and its nearest
 *  depth: whether it hides it (`hiddenByPyramid`). */
export type PyramidHides = (rect: Vec4, nearest: number) => boolean

/** `bladeBoxHidden`'s twin, the pyramid answering by `hides`. */
export function bladeBoxHidden(
  uni: BladeSeedValues,
  lo: readonly number[],
  hi: readonly number[],
  hides: PyramidHides,
) {
  if (!(uni.flags & BLADE_PYRAMID)) return false
  let lowX = 1e30,
    lowY = 1e30,
    highX = -1e30,
    highY = -1e30,
    nearest = 0
  for (let k = 0; k < 8; k++) {
    const p = [k & 1 ? hi[0]! : lo[0]!, k & 2 ? hi[1]! : lo[1]!, k & 4 ? hi[2]! : lo[2]!]
    const c = bladeClip(uni, p)
    if (c[3] <= uni.near) return false
    const nx = c[0] / c[3],
      ny = c[1] / c[3]
    lowX = Math.min(lowX, nx)
    lowY = Math.min(lowY, ny)
    highX = Math.max(highX, nx)
    highY = Math.max(highY, ny)
    nearest = Math.max(nearest, c[2] / c[3])
  }
  const [ax, ay] = ndcToPixel(lowX, highY, uni.width, uni.height),
    [bx, by] = ndcToPixel(highX, lowY, uni.width, uni.height)
  return hides(
    [Math.floor(ax) - 1, Math.floor(ay) - 1, Math.ceil(bx) + 1, Math.ceil(by) + 1],
    nearest,
  )
}

/** `ndcToPixel`'s arithmetic. */
const ndcToPixel = (x: number, y: number, width: number, height: number): Vec2 => [
  (0.5 * x + 0.5) * width,
  (-0.5 * y + 0.5) * height,
]

/** `bladeTileWeight`'s twin. */
export function bladeTileWeight(ground: GroundRead, lo: readonly number[], hi: readonly number[]) {
  const quad = ground.grid.quad,
    o = ground.origins,
    side = GROUND_CLIPMAP_SIDE
  for (let l = 0; l < GROUND_CLIPMAP_LEVELS; l++) {
    const s = quad * 2 ** l,
      ax = Math.floor(lo[0]! / s),
      az = Math.floor(lo[1]! / s),
      bx = Math.floor(hi[0]! / s),
      bz = Math.floor(hi[1]! / s),
      ox = o[2 * l]!,
      oz = o[2 * l + 1]!
    if (ax < ox || az < oz || bx + 1 >= ox + side || bz + 1 >= oz + side) continue
    if (l > 0) {
      const fax = Math.floor(lo[0]! / (0.5 * s)),
        faz = Math.floor(lo[1]! / (0.5 * s)),
        fbx = Math.floor(hi[0]! / (0.5 * s)),
        fbz = Math.floor(hi[1]! / (0.5 * s)),
        fox = o[2 * (l - 1)]!,
        foz = o[2 * (l - 1) + 1]!
      if (fbx >= fox && fbz >= foz && fax < fox + side && faz < foz + side) return 1
    }
    const bax = ax >> 2,
      baz = az >> 2,
      bbx = bx >> 2,
      bbz = bz >> 2
    if (bbx - bax > 2 || bbz - baz > 2) return 1
    let most = 0
    for (let v = baz; v <= bbz; v++)
      for (let u = bax; u <= bbx; u++)
        most = Math.max(
          most,
          groundBlockMax(ground.texels, o, quad, (u * 4 + 0.5) * s, (v * 4 + 0.5) * s, l),
        )
    return most
  }
  return 1
}

/** `bladeTileShown`'s twin. */
export function bladeTileShown(
  uni: BladeSeedValues,
  ground: GroundRead,
  k: number,
  fx: number,
  fz: number,
  hides: PyramidHides,
) {
  const s = uni.cell * 2 ** k
  const lo = [fx * s, fz * s],
    hi = [lo[0]! + BLADE_TILE * s, lo[1]! + BLADE_TILE * s]
  const clo = [lo[0]! + 0.5 * s, lo[1]! + 0.5 * s],
    chi = [hi[0]! - 0.5 * s, hi[1]! - 0.5 * s]
  const e = [uni.eye[0], uni.eye[2]]
  const clampTo = (a: number[], b: number[]) => e.map((v, i) => clamp(v, a[i]!, b[i]!))
  const [nx, nz] = clampTo(clo, chi)
  const nearest = ringDistance(uni, nx!, nz!)
  const far = [0, 1].map((i) =>
    Math.abs(chi[i]! - e[i]!) > Math.abs(clo[i]! - e[i]!) ? chi[i]! : clo[i]!,
  )
  const farthest = ringDistance(uni, far[0]!, far[1]!)
  if (k > 0 && farthest < ringRadius(uni, k - 1)) return false
  if (nearest - s >= ringRadius(uni, k)) return false
  const [tx, tz] = clampTo(lo, hi)
  if (ringDistance(uni, tx!, tz!) >= uni.end) return false
  if (bladeTileWeight(ground, lo, hi) <= uni.allowed[0]) return false
  const reach = uni.bladeHeight[1] + uni.bladeWidth[1]
  const blo = [lo[0]! - reach, uni.ground[0], lo[1]! - reach],
    bhi = [hi[0]! + reach, uni.ground[1] + uni.bladeHeight[1], hi[1]! + reach]
  if (bladeBoxOutside(uni, blo, bhi)) return false
  return !bladeBoxHidden(uni, blo, bhi, hides)
}

/** `bladeRange`'s twin. */
export function bladeRange(uni: BladeSeedValues, s: BladeSeed, hides: PyramidHides) {
  const reach = s.height + s.width
  const lo = [s.root[0] - reach, s.root[1], s.root[2] - reach],
    hi = [s.root[0] + reach, s.root[1] + s.height, s.root[2] + reach]
  if (bladeBoxOutside(uni, lo, hi) || bladeBoxHidden(uni, lo, hi, hides)) return BLADE_NONE
  const depth =
    (s.root[0] - uni.eye[0]) * uni.forward[0] +
    (s.root[1] - uni.eye[1]) * uni.forward[1] +
    (s.root[2] - uni.eye[2]) * uni.forward[2]
  const pixels = uni.focal / Math.max(depth, uni.near)
  const wide = s.width * pixels
  if (wide < BLADE_MIN_PIXELS && s.widen >= wide / BLADE_MIN_PIXELS) return BLADE_NONE
  const tall = s.height * pixels
  if (tall >= BLADE_LOD_PIXELS[0]) return 0
  if (tall >= BLADE_LOD_PIXELS[1]) return 1
  return 2
}

/** `bladePackTint`'s twin. */
export function bladePackTint(colour: readonly number[], fade: number) {
  const q = [...colour.map((c) => Math.sqrt(saturate(c))), saturate(fade)].map((v) =>
    Math.trunc(v * 255 + 0.5),
  )
  return (q[0]! | (q[1]! << 8) | (q[2]! << 16) | (q[3]! << 24)) >>> 0
}

/** What the image drew at a pixel, for `bladeTint`'s twin: its opaque depth and its base colour. */
export interface DrawnSurfaces {
  depth(x: number, y: number): number
  albedo(x: number, y: number): readonly number[]
}

/** `bladeTint`'s twin. */
export function bladeTint(uni: BladeSeedValues, s: BladeSeed, drawn: DrawnSurfaces) {
  let colour: readonly number[] = uni.rootColor
  const c = bladeClip(uni, s.root)
  if (uni.flags & BLADE_ALBEDO && c[3] > uni.near) {
    const nz = c[2] / c[3],
      [px, py] = ndcToPixel(c[0] / c[3], c[1] / c[3], uni.width, uni.height)
    if (px >= 0 && py >= 0 && px < uni.width && py < uni.height) {
      const x = Math.trunc(px),
        y = Math.trunc(py)
      if (Math.abs(drawn.depth(x, y) - nz) <= BLADE_TINT_DEPTH * nz) colour = drawn.albedo(x, y)
    }
  }
  return bladePackTint(colour, bladeFade(uni, s.distance))
}

/** Every leaf of ring `k`'s tiles, as the first pass lists the tiles and the second runs their
 *  cells, each `visit(x, z)` — the twin of the passes' walk, the tiles not culled. */
export function forEachRingCell(
  uni: BladeSeedValues,
  k: number,
  visit: (x: number, z: number) => void,
) {
  const [ox, oz] = uni.ringOrigin[k]!
  const side = uni.tileSide * BLADE_TILE
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) if (bladeLeaf(uni, ox + i, oz + j, k)) visit(ox + i, oz + j)
}
