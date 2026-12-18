import { clamp, mix, saturate } from '../../../../../../math/src/scalar/reals.ts'
import { length2, length3 } from '../../../../../../math/src/vector/vector.ts'
import { normalMatrix3 } from '../../../../../../math/src/matrix/matrix3.ts'
import type { CheckedBlades } from '../grassOptions.ts'
import { bladeUnit, rand4dPcg32, smoothstepBetween } from './seedTwin.ts'
import { BLADE_NORMAL_BITS } from './seedWgsl.ts'
import { putVec4 } from '../../../../gpu/core/fieldLayout.ts'
import {
  BLADE_CANOPY_SLOPES,
  BLADE_DRAW,
  BLADE_DRAW_SALT,
  BLADE_LAID_SLOPES,
  BLADE_LEAF_SHAPE,
  BLADE_NORMAL_FAR,
  BLADE_OCCLUSION_FLOOR,
  BLADE_OCCLUSION_K,
  BLADE_PUSH_ROOT,
  BLADE_ROUND,
  BLADE_TUFT_SALT,
  BLADE_TILT_MOST,
  BLADE_WIND_HALF,
  BLADE_WIND_ROOT,
} from './bladeWgsl.ts'
import { PUSH_LIFE_SECONDS } from './pushWgsl.ts'

/**
 * THE BLADES DRAWN, ON THE PROCESSOR: what the host writes the raster's uniform from
 * (`writeBladeDraw`), the terrain's frame the blades are carried by and the seeding's variety in
 * its local metres (`bladeSpace`, `localBlades`), and the TypeScript twin of the raster's
 * functions (`bladeWgsl.ts`), step for step: a test runs both on the same values.
 */

type Vec2 = [number, number]
type Vec3 = [number, number, number]
type Vec4 = [number, number, number, number]

/** The raster's uniform by its members, as the shader runner builds a structure. */
export interface BladeDrawValues {
  worldToClip: number[]
  viewToClip: number[]
  beforeToClip: number[]
  axisX: Vec4
  axisY: Vec4
  axisZ: Vec4
  normalX: Vec4
  normalY: Vec4
  normalZ: Vec4
  eyeLocal: Vec3
  focal: number
  eyeWorld: Vec3
  near: number
  forward: Vec3
  heightMax: number
  rootColor: Vec3
  bend: number
  tipColor: Vec3
  lean: number
  dryColor: Vec3
  twist: number
  width: Vec2
  tipTaper: number
  stiffness: number
  colorVariation: number
  groundTint: number
  roughness: number
  transmission: number
  opacity: number
  minPixels: number
  leafArea: number
  trample: Vec4
  ranges: Vec4
  swaying: number
}

/**
 * A TERRAIN'S FRAME AS THE BLADES READ IT: its matrix's linear part (`axes`, a column a local axis:
 * where the local x, y and z units lie in the world), its inverse transpose (`normals`, what
 * carries a normal), the stretch of each axis (`scale`, the columns' lengths), and the scales the
 * seeding's local metres are told in — `least`, the least of the three, which no size is
 * underestimated by, and `across`, `√(sx · sz)`, the ground's mean stretch. Written in place.
 */
export interface BladeSpace {
  readonly axes: Float64Array
  readonly normals: Float64Array
  readonly scale: Float64Array
  least: number
  across: number
}

export const createBladeSpace = (): BladeSpace => ({
  axes: new Float64Array(9),
  normals: new Float64Array(9),
  scale: new Float64Array(3),
  least: 1,
  across: 1,
})

/** `space` written from `m`, a terrain's world matrix (column-major, 16 numbers). Whether it is a
 *  frame the blades can stand in: none of its axes flat. */
export function bladeSpace(space: BladeSpace, m: ArrayLike<number>) {
  const a = space.axes,
    s = space.scale
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) a[3 * c + r] = m[4 * c + r]!
    s[c] = length3(a[3 * c]!, a[3 * c + 1]!, a[3 * c + 2]!)
  }
  const det =
    a[0]! * (a[4]! * a[8]! - a[5]! * a[7]!) -
    a[3]! * (a[1]! * a[8]! - a[2]! * a[7]!) +
    a[6]! * (a[1]! * a[5]! - a[2]! * a[4]!)
  if (!(Math.abs(det) > 1e-12) || !(Math.min(s[0]!, s[1]!, s[2]!) > 0)) return false
  normalMatrix3(space.normals, m)
  space.least = Math.min(s[0]!, s[1]!, s[2]!)
  space.across = Math.sqrt(s[0]! * s[2]!)
  return true
}

/**
 * The variety the seeding sows in the terrain's local metres for a terrain stretched as `space`
 * says, so that its blades are the world's: the density a local 100 m² holds — the world's times
 * `sx · sz`, so the blades a world's square metre holds are the variety's whatever the stretch —;
 * heights and widths in the least scale's local metres, so its boxes never fall short; distances
 * and the swells' size by the ground's mean stretch. The raster draws each blade's height and
 * width from the variety's own metres (`bladeLook`): only their shares travel in the records. The
 * variety itself where the terrain is not stretched.
 */
export function localBlades(variety: CheckedBlades, space: BladeSpace): CheckedBlades {
  const [sx, sy, sz] = space.scale,
    { least, across } = space
  if (sx === 1 && sy === 1 && sz === 1) return variety
  const { blades } = variety
  return {
    ...variety,
    density: variety.density * sx! * sz!,
    startCullDistance: variety.startCullDistance / across,
    endCullDistance: variety.endCullDistance / across,
    blades: {
      ...blades,
      height: [blades.height[0] / least, blades.height[1] / least],
      width: [blades.width[0] / least, blades.width[1] / least],
      heightVariation: {
        scale: blades.heightVariation.scale / across,
        amount: blades.heightVariation.amount,
      },
    },
  }
}

/** What the raster's uniform is written from beside the variety: the view and the terrain's
 *  frame at this image. */
export interface BladeDrawFrame {
  /** The world relative to the eye to clip space, column-major, the image's jitter in it. */
  readonly worldToClip: ArrayLike<number>
  /** The same with no jitter, and to the image before's clip space by its camera — the velocity
   *  stage's `prevViewProj` —: what a blade's own reprojection vector is measured by. */
  readonly viewToClip: ArrayLike<number>
  readonly beforeToClip: ArrayLike<number>
  readonly space: BladeSpace
  /** The eye in the terrain's local metres and in the world. */
  readonly eyeLocal: ArrayLike<number>
  readonly eyeWorld: ArrayLike<number>
  /** The view's forward in the world, unit; its focal length in pixels at a unit depth; its near
   *  plane. */
  readonly forward: ArrayLike<number>
  readonly focal: number
  readonly near: number
  /** Each range's first record, then the end (`BladeSeedValues.ranges`). */
  readonly ranges: ArrayLike<number>
  /** The narrowest a blade is drawn, in pixels. */
  readonly minPixels: number
  /** Whether the view's wind or its push field moved since the image before (`bladeTiltThen`):
   *  its wind's two states apart (`windMoves`), or its field drawn again (`PushField.drawn`). */
  readonly swaying: boolean
}

/** Column `c` of the 3×3 `from` (column-major) into `f` at `to`, as a `vec4f` its fourth 0. */
function writeColumn(f: Float32Array, from: Float64Array, c: number, to: number) {
  putVec4(f, to, from[3 * c]!, from[3 * c + 1]!, from[3 * c + 2]!)
}

/**
 * A variety's wake as its blades read it (`pushBend`), into `f` at `to`: the seconds a trodden blade
 * stays laid (`trampleHold`), those by which it stands again — the lift `trampleDuration − hold`
 * stretched by `1.5 − stiffness`, half as long for the stiffest, half again for the softest —, how
 * far it lies (`trampleDepth`), each within the field's life (`PUSH_LIFE_SECONDS`) and the lift
 * never none, so the bend sinks to none as the push does.
 */
export function bladeTrample(f: Float32Array, to: number, blades: TrampleFields) {
  const hold = trampleHoldOf(blades)
  putVec4(f, to, hold, trampleEnd(blades, hold), blades.trampleDepth)
}

type TrampleFields = Pick<
  CheckedBlades['blades'],
  'trampleHold' | 'trampleDuration' | 'trampleDepth' | 'stiffness'
>

/** The least a wake's hold falls short of the field's life, and its lift lasts (`bladeTrample`). */
const TRAMPLE_LEAST = 1 / 64
const trampleHoldOf = (blades: TrampleFields) =>
  Math.min(blades.trampleHold, PUSH_LIFE_SECONDS - TRAMPLE_LEAST)

/** The seconds after a step by which a variety's trodden blade stands again (`bladeTrample`'s
 *  second): past them, what the field holds bends it no more. */
export function trampleEnd(blades: TrampleFields, hold = trampleHoldOf(blades)) {
  const lift = Math.max((blades.trampleDuration - hold) * (1.5 - blades.stiffness), TRAMPLE_LEAST)
  return Math.min(hold + lift, PUSH_LIFE_SECONDS)
}

/** A variety's leaf area, square metres of leaf a square metre of ground (`bladeOcclusion`): its
 *  blades a square metre (`density` a 100 m²) times their mean height and mean root width, times
 *  a tapered blade's share of that rectangle (`BLADE_LEAF_SHAPE`), in the world's metres. */
export function bladeLeafArea(variety: CheckedBlades) {
  const { height, width } = variety.blades
  return (
    (variety.density / 100) *
    0.5 *
    (height[0] + height[1]) *
    0.5 *
    (width[0] + width[1]) *
    BLADE_LEAF_SHAPE
  )
}

/** The raster's uniform for `variety` at `frame`, into `words` (`BLADE_DRAW.words` of them, read
 *  as floats `f` and unsigned `u`). Allocates nothing. */
export function writeBladeDraw(
  f: Float32Array,
  u: Uint32Array,
  variety: CheckedBlades,
  frame: BladeDrawFrame,
) {
  const at = BLADE_DRAW.at,
    { blades } = variety,
    { axes, normals } = frame.space
  f.set(frame.worldToClip, at.worldToClip)
  f.set(frame.viewToClip, at.viewToClip)
  f.set(frame.beforeToClip, at.beforeToClip)
  writeColumn(f, axes, 0, at.axisX)
  writeColumn(f, axes, 1, at.axisY)
  writeColumn(f, axes, 2, at.axisZ)
  writeColumn(f, normals, 0, at.normalX)
  writeColumn(f, normals, 1, at.normalY)
  writeColumn(f, normals, 2, at.normalZ)
  for (let k = 0; k < 3; k++) {
    f[at.eyeLocal + k] = frame.eyeLocal[k]!
    f[at.eyeWorld + k] = frame.eyeWorld[k]!
    f[at.forward + k] = frame.forward[k]!
    f[at.rootColor + k] = blades.rootColor[k]!
    f[at.tipColor + k] = blades.tipColor[k]!
    f[at.dryColor + k] = blades.dryColor[k]!
  }
  f[at.focal] = frame.focal
  f[at.near] = frame.near
  f[at.heightMax] = blades.height[1]
  f[at.bend] = blades.bend
  f[at.lean] = blades.lean
  f[at.twist] = blades.twist
  f[at.width] = blades.width[0]
  f[at.width + 1] = blades.width[1]
  f[at.tipTaper] = blades.tipTaper
  f[at.stiffness] = blades.stiffness
  f[at.colorVariation] = blades.colorVariation
  f[at.groundTint] = blades.groundTint
  f[at.roughness] = blades.roughness
  f[at.transmission] = blades.transmission
  f[at.opacity] = blades.opacity
  f[at.minPixels] = frame.minPixels
  f[at.leafArea] = bladeLeafArea(variety)
  bladeTrample(f, at.trample, blades)
  const { ranges } = frame
  putVec4(u, at.ranges, ranges[0]!, ranges[1]!, ranges[2]!, ranges[3]!)
  u[at.swaying] = frame.swaying ? 1 : 0
}

/** The uniform's words read back by member (`writeBladeDraw` undone): what the twin and the shader
 *  runner read.
 *  @internal */
export function bladeDrawValues(f: Float32Array, u: Uint32Array): BladeDrawValues {
  const at = BLADE_DRAW.at
  const v2 = (k: number): Vec2 => [f[k]!, f[k + 1]!]
  const v3 = (k: number): Vec3 => [f[k]!, f[k + 1]!, f[k + 2]!]
  const v4 = (k: number): Vec4 => [f[k]!, f[k + 1]!, f[k + 2]!, f[k + 3]!]
  return {
    worldToClip: Array.from(f.subarray(at.worldToClip, at.worldToClip + 16)),
    viewToClip: Array.from(f.subarray(at.viewToClip, at.viewToClip + 16)),
    beforeToClip: Array.from(f.subarray(at.beforeToClip, at.beforeToClip + 16)),
    axisX: v4(at.axisX),
    axisY: v4(at.axisY),
    axisZ: v4(at.axisZ),
    normalX: v4(at.normalX),
    normalY: v4(at.normalY),
    normalZ: v4(at.normalZ),
    eyeLocal: v3(at.eyeLocal),
    focal: f[at.focal]!,
    eyeWorld: v3(at.eyeWorld),
    near: f[at.near]!,
    forward: v3(at.forward),
    heightMax: f[at.heightMax]!,
    rootColor: v3(at.rootColor),
    bend: f[at.bend]!,
    tipColor: v3(at.tipColor),
    lean: f[at.lean]!,
    dryColor: v3(at.dryColor),
    twist: f[at.twist]!,
    width: v2(at.width),
    tipTaper: f[at.tipTaper]!,
    stiffness: f[at.stiffness]!,
    colorVariation: f[at.colorVariation]!,
    groundTint: f[at.groundTint]!,
    roughness: f[at.roughness]!,
    transmission: f[at.transmission]!,
    opacity: f[at.opacity]!,
    minPixels: f[at.minPixels]!,
    leafArea: f[at.leafArea]!,
    trample: v4(at.trample),
    ranges: [u[at.ranges]!, u[at.ranges + 1]!, u[at.ranges + 2]!, u[at.ranges + 3]!],
    swaying: u[at.swaying]!,
  }
}

// ---- The twin of `bladeWgsl.ts` ----

/** @internal A blade as `bladeLook` answers it. */
export interface BladeLook {
  height: number
  yaw: number
  width: number
  dry: number
  tone: number
}

/** @internal `bladeLook`'s twin. */
export const bladeLook = (draw: BladeDrawValues, packed: number): BladeLook => ({
  height: ((packed & 255) / 255) * draw.heightMax,
  yaw: ((packed >>> 8) & 255) * (6.283185307179586 / 256),
  width: mix(draw.width[0], draw.width[1], ((packed >>> 16) & 15) / 15),
  dry: ((packed >>> 20) & 15) / 15,
  tone: (packed >>> 24) / 255,
})

/** `octCellsDecode`'s twin (`math/src/wgsl/octahedral.ts`): the unit normal of two octahedral
 *  cells of `bits` bits, `z` its pole. */
function octCellsDecode(cx: number, cy: number, bits: number): Vec3 {
  const step = 2 / ((1 << bits) - 1),
    ex = cx * step - 1,
    ey = cy * step - 1,
    z = 1 - Math.abs(ex) - Math.abs(ey),
    lack = z < 0 ? Math.min(-z, 1) : 0
  return unit3([ex >= 0 ? ex - lack : ex + lack, ey >= 0 ? ey - lack : ey + lack, z])
}

/** @internal `bladeGroundOf`'s twin: `[normal x, y, z, weight]`. */
export function bladeGroundOf(word: number): Vec4 {
  const mask = (1 << BLADE_NORMAL_BITS) - 1
  const [x, z, y] = octCellsDecode(
    word & mask,
    (word >>> BLADE_NORMAL_BITS) & mask,
    BLADE_NORMAL_BITS,
  )
  return [x, y, z, (word >>> (2 * BLADE_NORMAL_BITS)) / 255]
}

const bits = new Float32Array(2),
  ints = new Int32Array(bits.buffer)

/** The shader's `rand4dPcg32` of `root` read as its `f32` words, with `salt` and `k`. */
function rootHash(root: readonly number[], salt: number, k: number) {
  bits[0] = root[0]!
  bits[1] = root[1]!
  return rand4dPcg32([ints[0]!, ints[1]!, salt, k])
}

/** @internal `bladeJitter`'s twin. */
export const bladeJitter = (root: readonly number[]) =>
  bladeUnit(rootHash(root, BLADE_DRAW_SALT, 0)[0]!)

const cut = (t: Vec2): Vec2 => {
  const l = length2(t[0], t[1])
  return l > BLADE_TILT_MOST ? [(t[0] * BLADE_TILT_MOST) / l, (t[1] * BLADE_TILT_MOST) / l] : t
}

/** @internal `bladeTilt`'s twin. */
export function bladeTilt(
  draw: BladeDrawValues,
  facing: readonly number[],
  windV: readonly number[],
  push: readonly number[],
  u: number,
): Vec4 {
  const give = 1 / (1 + 2 * draw.stiffness * (0.7 + 0.6 * u))
  const k = give / (length2(windV[0]!, windV[1]!) + BLADE_WIND_HALF)
  const w = [windV[0]! * k, windV[1]! * k]
  const lean = draw.lean * (0.6 + 0.8 * u)
  const rest = [facing[0]! * lean, facing[1]! * lean]
  const root = cut([
    rest[0]! + w[0]! * BLADE_WIND_ROOT + push[0]! * BLADE_PUSH_ROOT,
    rest[1]! + w[1]! * BLADE_WIND_ROOT + push[1]! * BLADE_PUSH_ROOT,
  ])
  const tip = cut([
    rest[0]! + facing[0]! * draw.bend + w[0]! + push[0]!,
    rest[1]! + facing[1]! * draw.bend + w[1]! + push[1]!,
  ])
  return [root[0], root[1], tip[0], tip[1]]
}

/** `bladeLean`'s twin. */
function bladeLean(tx: number, tz: number): Vec3 {
  const l = length2(tx, tz),
    a = l * 1.5707963267948966
  const dx = l > 1e-6 ? tx / l : 0,
    dz = l > 1e-6 ? tz / l : 0
  return [dx * Math.sin(a), Math.cos(a), dz * Math.sin(a)]
}

/** @internal A spine as `bladeCurve` answers it. */
export interface BladeCurve {
  p1: Vec3
  p2: Vec3
}

/** @internal `bladeCurve`'s twin. */
export function bladeCurve(height: number, tilt: readonly number[]): BladeCurve {
  const a = bladeLean(tilt[0]!, tilt[1]!),
    b = bladeLean(tilt[2]!, tilt[3]!)
  const p1 = a.map((v) => v * 0.5 * height) as Vec3
  const p2 = p1.map((v, i) => v + b[i]! * 0.5 * height) as Vec3
  const speed = (t: number) =>
    length3(...(p1.map((v, k) => 2 * v + 2 * (p2[k]! - 2 * v) * t) as Vec3))
  const l = (5 * speed(0.1127016653792583) + 8 * speed(0.5) + 5 * speed(0.8872983346207417)) / 18
  const s = l > 0 ? height / l : 1
  return { p1: p1.map((v) => v * s) as Vec3, p2: p2.map((v) => v * s) as Vec3 }
}

/** @internal A vertex as `bladeVertexAt` answers it. */
export interface BladeVertex {
  offset: Vec3
  normal: Vec3
  t: number
}

const unit3 = (v: readonly number[]): Vec3 => {
  const l = length3(v[0]!, v[1]!, v[2]!)
  return [v[0]! / l, v[1]! / l, v[2]! / l]
}
const dot3 = (a: readonly number[], b: readonly number[]) =>
  a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!

/** `bladeFar`'s twin. */
export const bladeFar = (pixels: number) => 1 - smoothstepBetween(0.75, 4, pixels)

/** @internal `bladeAcross`'s twin. */
export function bladeAcross(yaw: number, toEye: readonly number[], turn: number): Vec2 {
  const own: Vec2 = [Math.cos(yaw), Math.sin(yaw)]
  const square2: Vec2 = [toEye[1]!, -toEye[0]!]
  const sign = own[0] * square2[0] + own[1] * square2[1] >= 0 ? 1 : -1
  const across: Vec2 = [mix(own[0], square2[0] * sign, turn), mix(own[1], square2[1] * sign, turn)]
  const al = length2(across[0], across[1])
  return al * al > 1e-12 ? [across[0] / al, across[1] / al] : own
}

/** @internal `bladeFace`'s twin. */
export function bladeFace(across: readonly number[], toEye: readonly number[], level: number) {
  const a = (across[0]! * toEye[0]! + across[1]! * toEye[1]!) * level
  return Math.sqrt(Math.max(1 - a * a, 0))
}

/** `bladeToEye`'s twin: `[toEye x, toEye z, level]` of the root `rel` from the eye, the world's
 *  metres. */
export function bladeToEye(rel: readonly number[]): Vec3 {
  const flat = rel[0]! * rel[0]! + rel[2]! * rel[2]!,
    all = flat + rel[1]! * rel[1]!
  const level = Math.sqrt(flat / Math.max(all, 1e-12))
  if (!(flat > 1e-12)) return [1, 0, level]
  const l = Math.sqrt(flat)
  return [-rel[0]! / l, -rel[2]! / l, level]
}

/** `bladeSeenFace`'s twin. */
export const bladeSeenFace = (yaw: number, eye: readonly number[], far: number) =>
  bladeFace(bladeAcross(yaw, eye, mix(0.2, 0.8, far)), eye, eye[2]!)

/** @internal `bladeVertexAt`'s twin. */
export function bladeVertexAt(
  draw: BladeDrawValues,
  i: number,
  rows: number,
  curve: BladeCurve,
  yaw: number,
  toEye: readonly number[],
  turn: number,
  twist: number,
  width: number,
): BladeVertex {
  const tip = i >= 2 * rows
  const t = tip ? 1 : Math.floor(i / 2) / rows
  const edge = tip ? 0 : (i & 1) === 1 ? 1 : -1
  const { p1, p2 } = curve
  const point = [0, 1, 2].map((k) => p1[k]! * (2 * (1 - t) * t) + p2[k]! * t * t)
  let tangent: Vec3 = [0, 1, 2].map(
    (k) => p1[k]! * (2 * (1 - t)) + (p2[k]! - p1[k]!) * (2 * t),
  ) as Vec3
  tangent = dot3(tangent, tangent) > 1e-20 ? unit3(tangent) : [0, 1, 0]
  const across = bladeAcross(yaw, toEye, turn)
  const a = twist * t,
    c = Math.cos(a),
    s = Math.sin(a)
  const side0: Vec3 = [across[0] * c - across[1] * s, 0, across[0] * s + across[1] * c]
  const d = dot3(side0, tangent)
  const square = side0.map((v, k) => v - tangent[k]! * d)
  const side = dot3(square, square) > 1e-12 ? unit3(square) : side0
  const normal = unit3([
    side[1] * tangent[2] - side[2] * tangent[1],
    side[2] * tangent[0] - side[0] * tangent[2],
    side[0] * tangent[1] - side[1] * tangent[0],
  ])
  const p = mix(4, 1, draw.tipTaper)
  const w = width * (1 - t ** p)
  return {
    offset: point.map((v, k) => v + side[k]! * 0.5 * edge * w) as Vec3,
    normal: unit3(normal.map((v, k) => v + side[k]! * edge * BLADE_ROUND)),
    t,
  }
}

/** @internal A tuft's blades on its card as `tuftShape` answers them. */
export interface TuftShape {
  centres: Vec4
  leans: Vec4
}

/** @internal `tuftShape`'s twin. */
export function tuftShape(root: readonly number[]): TuftShape {
  const a = rootHash(root, BLADE_TUFT_SALT, 0),
    b = rootHash(root, BLADE_TUFT_SALT, 1)
  return {
    centres: a.map((h, k) => (k + 0.5 + (bladeUnit(h) - 0.5) * 0.4) * 0.25) as Vec4,
    leans: b.map((h) => (bladeUnit(h) - 0.5) * 0.1) as Vec4,
  }
}

/** @internal A tuft's corner as `tuftCornerAt` answers it. */
export interface TuftCorner {
  offset: Vec3
  uv: Vec2
}

/** @internal `tuftCornerAt`'s twin. */
export function tuftCornerAt(
  i: number,
  curve: BladeCurve,
  side: readonly number[],
  wide: number,
): TuftCorner {
  const t = Math.floor(i / 2) * 0.5,
    u = i & 1
  const across = (u - 0.5) * wide
  const { p1, p2 } = curve
  const at = (k: number) => p1[k]! * (2 * (1 - t) * t) + p2[k]! * t * t
  return {
    offset: [at(0) + side[0]! * across, at(1), at(2) + side[1]! * across],
    uv: [u, t],
  }
}

/** @internal `bladeDrawnWidth`'s twin. */
export const bladeDrawnWidth = (
  draw: Pick<BladeDrawValues, 'minPixels' | 'focal'>,
  width: number,
  face: number,
  depth: number,
) => Math.max(width, (draw.minPixels * depth) / (draw.focal * Math.max(face, 0.01)))

/** @internal `tuftBladeWide`'s twin. */
export const tuftBladeWide = (
  draw: Pick<BladeDrawValues, 'minPixels' | 'focal'>,
  width: number,
  face: number,
  depth: number,
) => Math.max(width * face, (draw.minPixels * depth) / draw.focal)

/** @internal `tuftAlpha`'s twin. */
export function tuftAlpha(
  draw: Pick<BladeDrawValues, 'tipTaper'>,
  uv: readonly number[],
  du: number,
  share: number,
  shape: TuftShape,
) {
  const v = saturate(uv[1]!)
  const half = 0.5 * share * (1 - v ** mix(4, 1, draw.tipTaper))
  let sum = 0
  for (let k = 0; k < 4; k++) {
    const c = shape.centres[k]! + shape.leans[k]! * v
    sum += Math.max(
      Math.min(uv[0]! + 0.5 * du, c + half) - Math.max(uv[0]! - 0.5 * du, c - half),
      0,
    )
  }
  return saturate(sum / du)
}

/** @internal `bladeTintOf`'s twin. */
export function bladeTintOf(tint: number): Vec4 {
  const q = [tint & 255, (tint >>> 8) & 255, (tint >>> 16) & 255, tint >>> 24].map(
    (v) => v * (1 / 255),
  )
  return [q[0]! * q[0]!, q[1]! * q[1]!, q[2]! * q[2]!, q[3]!]
}

/** `bladeOcclusion`'s twin. */
export const bladeOcclusion = (draw: Pick<BladeDrawValues, 'leafArea'>, t: number, weight = 1) =>
  clamp(Math.exp(-BLADE_OCCLUSION_K * draw.leafArea * weight * (1 - t)), BLADE_OCCLUSION_FLOOR, 1)

/** @internal `bladeShade`'s twin. */
export const bladeShade = (
  draw: Pick<BladeDrawValues, 'leafArea'>,
  t: number,
  push: readonly number[],
  weight = 1,
) => mix(bladeOcclusion(draw, t, weight), 1, Math.min(length2(push[0]!, push[1]!), 1))

/** `bladeRoughness`'s twin: `roughness` widened by the share `lie` a blade lies by, 0 to 1. A
 *  push's lie is its tilt, `min(|push|, 1)`; a laid mat's, 1 (the lay's, `layPass.ts`). */
export const bladeRoughness = (roughness: number, lie: number) =>
  widenedRoughness(roughness, BLADE_LAID_SLOPES * saturate(lie))

/** `roughness` whose lobe's `α² = roughness⁴` takes the slope variance `slopes` more; 1 at most. */
const widenedRoughness = (roughness: number, slopes: number) =>
  Math.min(Math.sqrt(Math.sqrt(roughness ** 4 + slopes)), 1)

/** @internal `bladeLobe`'s twin: the unit normal and the roughness a blade's pixel writes. */
export function bladeLobe(
  face: readonly number[],
  ground: readonly number[],
  toward: readonly number[],
  blend: number,
  fade: number,
  rough: number,
): Vec4 {
  const b = mix(blend, BLADE_NORMAL_FAR, fade)
  const m = [0, 1, 2].map((k) => mix(mix(face[k]!, toward[k]!, fade), ground[k]!, b))
  const l = Math.max(length3(m[0]!, m[1]!, m[2]!), 1e-4)
  // A unit normal's length may round a hair over 1: no spread is lost there, none taken away.
  const slopes = mix(Math.max((2 * (1 - l)) / l, 0), BLADE_CANOPY_SLOPES, fade)
  return [m[0]! / l, m[1]! / l, m[2]! / l, widenedRoughness(rough, slopes)]
}

/** The roughness of a canopy of blades of roughness `roughness` laid as a surface on the ground,
 *  the far blades of every yaw averaged (`BLADE_CANOPY_SLOPES`): `bladeLobe`'s at a full fade. */
export const bladeCanopyRoughness = (roughness: number) =>
  widenedRoughness(roughness, BLADE_CANOPY_SLOPES)

/** @internal `bladeColour`'s twin. */
export function bladeColour(
  draw: BladeDrawValues,
  look: BladeLook,
  tint: readonly number[],
  t: number,
  shade: number,
): Vec3 {
  const v = draw.colorVariation * (2 * look.tone - 1)
  const tone = [1.1, 1, 0.7],
    dry = Math.max(0, 1 + 0.5 * v)
  return [0, 1, 2].map((k) => {
    const root = mix(draw.rootColor[k]!, tint[k]!, draw.groundTint)
    let c = mix(root, draw.tipColor[k]!, t) * Math.max(0, 1 + v * tone[k]!)
    c = mix(c, draw.dryColor[k]! * dry, look.dry)
    c *= shade
    return saturate(mix(c, tint[k]!, tint[3]!))
  }) as Vec3
}

/** `bladeDitherCut`'s twin: the graph frame's `eye.w` and `frame` and the image's blue noise
 *  `noise` given.
 *  @internal */
export function bladeDitherCut(
  pixel: readonly number[],
  gone: number,
  eyeW: number,
  frame: number,
  noise: (coord: number[], frame: number) => number,
) {
  if (eyeW === 0) return gone >= 0.5
  const walked = eyeW >= 1.5 ? frame : 0
  return gone >= 1 || noise([Math.trunc(pixel[0]!), Math.trunc(pixel[1]!)], walked) < gone
}

/** `bladeVector`'s twin, the vector before its code: the device place of `now` (a clip position)
 *  less the one of `before`, or off the screen where `before` lies behind the camera then.
 *  @internal */
export function bladeVector(now: readonly number[], before: readonly number[]): Vec2 {
  const sx = now[0]! / now[3]!,
    sy = now[1]! / now[3]!
  if (!(before[3]! > 0)) return [4, 4]
  return [sx - before[0]! / before[3]!, sy - before[1]! / before[3]!]
}
