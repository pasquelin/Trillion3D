import { temporalPixelOf } from './temporalPixel.fixture.ts'
import { hitScope, orthoView, runScope, windowOf } from './temporalRun.fixture.ts'
import { unit } from '../../../../math/src/vector/vectorTuple.ts'

/** The depth of the mirror, the plane z = 0 facing +z, in the last view. */
const MIRROR = 10
/** The last view's lean (`orthoView`): its rays along (−1/40, 0, 1), so that the hit's image 20 m behind the mirror stands four pixels
 *  left of it, at texel (16, 10) — the camera turned since the last image, its image moved four pixels against its mirror's. `straight`,
 *  the last view looked along −z as this one: no parallax, the image read where its mirror is. */
const LEAN = 1 / 160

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
    ...runScope(texel, orthoView(moved, MIRROR, straight ? 0 : LEAN), {
      word: still ? 1 : 0,
      bias,
      loads,
    }),
    temporalOwnDepth: () => ownDepth,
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
    ...hitScope({ known, shift, moves: false }),
    // The 3 × 3's least and most the box's own bounds, so that a mirror's box is a rough lobe's, unless `high` says.
    temporalWindow: windowOf(0.5, 0.1, 0.1, 0.4, high),
  })
}
export const counted = (rough: number, hit: number, surface: number, run: Run = {}) =>
  stored(rough, hit, surface, run).count
