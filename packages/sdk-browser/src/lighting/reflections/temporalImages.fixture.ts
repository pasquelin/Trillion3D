import assert from 'node:assert/strict'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { temporalPixelOf } from './temporalPixel.fixture.ts'

const IDENTITY = new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
export const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-5, `${what}: ${a} against ${b}`)
/** The last image's drawn size, and the depth of the mirror, the plane z = 0 facing +z, in the last view. */
const SIZE = [64, 32]
const MIRROR = 10
/** The last view, orthographic and oblique: a world point (x, y, z) at device (x / 4 + z / 160 + bx, y / 4 + by), its depth 10 − z, so
 *  that the pixel's point, the origin, stands at the centre of texel (20, 10) — or half a texel right of it where the view `moved` —, and
 *  its hit's image 20 m behind the mirror four pixels left of it, at texel (16, 10): the camera turned since the last image, its image
 *  moved four pixels against its mirror's. The rays of that view lean along (−1/40, 0, 1). `straight`, the last view looked along −z as
 *  this one: no parallax, the image read where its mirror is. */
function lastView(moved: boolean, straight = false) {
  const bx = 20.5 / 32 - 1 + (moved ? 1 / 64 : 0)
  const m = [
    0.25,
    0,
    0,
    0,
    0,
    0.25,
    0,
    0,
    straight ? 0 : 1 / 160,
    0,
    -1,
    0,
    bx,
    1 - 10.5 / 16,
    MIRROR,
    1,
  ]
  return {
    radianceViewProj: new Mat(m),
    radianceInverse: new Mat([...invertMatrix4(new Float64Array(16), m)]),
  }
}

/** A history texel as the stand-ins tell it: its light (in red), whether it holds, its moment, its count, its depth. */
type Texel = [number, number, number, number, number]

/** How a test runs the pixel: whether the view `moved` half a texel since the last image, its hit's motion (`temporalHitMotion`:
 *  `known`, the image's `shift`; known and none by default), the texels whose history is missing (`missing`) or an occluder's
 *  (`occluded`, at half the mirror's depth), and the texels each read loaded (`loads`). */
interface Run {
  moved?: boolean
  straight?: boolean
  /** The bias toward a mirror the lobe is traced with (`reflectionSmoothBias`, none by default: the roughness traced the material's). */
  bias?: number
  known?: boolean
  shift?: number[]
  missing?: (x: number) => boolean
  occluded?: (x: number) => boolean
  /** The occluder's depth as a share of the mirror's (a half by default). */
  nearer?: number
  loads?: number[][]
  /** Whether the image is still (`ReflectionView.temporal.w`), and the neighbours whose point or lobe the pixel read (`reads`). */
  still?: boolean
  reads?: number[][]
  /** The cosine of the lobe's normal with the eye's direction (one by default: the mirror seen square on), and the angle, in
   *  degrees, its neighbours' lobes turn by a pixel away, convex (none by default: flat). */
  facing?: number
  turn?: number
  /** The most of the 3 × 3 resolved round the pixel, in red (the box's own bound, 0.6, by default). */
  high?: number
  /** The device depth the mirror moved by itself since the last image (`temporalOwnDepth`, none by default). */
  ownDepth?: number
}
const unit = (a: number[]) => a.map((v) => v / Math.hypot(...a))

/** The images a pixel of roughness `rough` counts, traced at full resolution, its point the origin seen along +z on the mirror, its hit
 *  20 m on, the setting twelve images: the texels left of x = 18 hold its hit's history, `hit` (in red), the others its surface's,
 *  `surface`, each of eleven images at the mirror's depth; the neighbourhood centred on 0.5 with an extent of 0.1. */
export function stored(rough: number, hit: number, surface: number, run: Run = {}) {
  const { moved = false, known = true, shift = [0, 0, 0], loads = [] } = run
  const { missing = () => false, occluded = () => false, straight = false, bias = 0 } = run
  const {
    nearer = 0.5,
    still = false,
    reads = [],
    facing = 1,
    turn = 0,
    high = 0.6,
    ownDepth = 0,
  } = run
  const HISTORY = {}
  const texel = ([x]: number[]): Texel => [
    x! <= 18 ? hit : surface,
    missing(x!) ? 0 : 1,
    0,
    11,
    occluded(x!) ? MIRROR * nearer : MIRROR,
  ]
  const N = [Math.sqrt(1 - facing * facing), 0, facing]
  const bent = Math.tan((turn * Math.PI) / 180)
  const neighbour = (at: number[]) =>
    at[0] !== 20 || at[1] !== 10 ? reads.push([at[0]!, at[1]!]) : 0
  return temporalPixelOf(rough, {
    reflectionView: {
      traced: [1, 0, 0, 0],
      temporal: [0, 0, 0, still ? 1 : 0],
      denoise: [12, 1, 0.03, 10],
      radiance: [...SIZE, 0, 0],
      jitter: [0, 0, 0, 0],
      slab: [0.01, 0, 1, 0],
      lobe: [0, 0, 0, bias],
      viewProj: IDENTITY,
      ...lastView(moved, straight),
    },
    historyIn: HISTORY,
    reflectionDone: () => true,
    view: { preExposure: [1, 0, 0, 0], viewport: [...SIZE, 0, 0] },
    // The mirror, the plane z = 0, a pixel 10 cm across, its point at (20, 10) the origin; its lobe's normal `N` there, turning by
    // `turn` a pixel away.
    surfacePointAt: (_: number, at: number[]) => (
      neighbour(at),
      [(at[0]! - 20) / 10, (at[1]! - 10) / 10, 0]
    ),
    surfaceTopRawAt: (at: number[]) => (
      neighbour(at),
      [...unit([N[0]! + (at[0]! - 20) * bent, N[1]! + (at[1]! - 10) * bent, N[2]!]), rough]
    ),
    interleavedGradientNoise: () => 0.5,
    temporalOwnMotion: () => [0, 0],
    temporalOwnDepth: () => ownDepth,
    temporalIn: {},
    textureLoad: (texture: object, at: number[]) =>
      texture === HISTORY ? (loads.push([at[0]!, at[1]!]), texel(at)) : [0, 0, 0, 0],
    historyValid: (t: Texel) => t[1] > 0,
    texelRadiance: (t: Texel) => [t[0], 0, 0],
    historyMoment: (t: Texel) => t[2],
    historyCount: (t: Texel) => t[3],
    historyDepth: (t: Texel) => t[4],
    reflectionDenoised: (c: number[]) => c,
    freshHit: () => 20,
    temporalHitMotion: () => ({ known, shift, moves: false }),
    reflectionBlock: () => [1, 1],
    reflectionJitter: () => [0, 0],
    // The 3 × 3's least and most the box's own bounds, so that a mirror's box is a rough lobe's, unless `high` says.
    temporalWindow: () => ({
      centre: [0.5, 0, 0],
      extent: [0.1, 0.1, 0.1],
      low: [0.4, -0.1, -0.1],
      high: [high, 0.1, 0.1],
    }),
  })
}
export const counted = (rough: number, hit: number, surface: number, run: Run = {}) =>
  stored(rough, hit, surface, run).count
