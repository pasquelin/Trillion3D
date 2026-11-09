/**
 * THE SLICES OF A SEGMENT: where the curve passes at a share of its length, the frame the source is
 * laid in there — the way the curve runs, the side and the up turned by the roll — and the scales
 * across and up its width gives (Unreal's `CalcSliceTransformAtSplineOffset`). Unreal eases a
 * landscape spline's width and roll from one point to the next by a half cosine; so do these, along
 * the length, so two segments meet with no kink in either. Copies are tiled along a segment as
 * Unreal's landscape spline tiles them: as many as its length holds at their scaled length, the
 * nearest whole number, each stretched a little to fit.
 */
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { curveDerivative, curvePoint, parameterAt, ROLL, WIDTH } from './curve.ts'
import type { SplineGround } from './splineTypes.ts'

/** The numbers of one slice: the curve's point, the way it runs, the side and the up (three each),
 *  then the scale across and the scale up. */
export const SLICE_NUMBERS = 14
/** Where each part lies in a slice's numbers. */
export const DIR = 3,
  SIDE = 6,
  UP = 9,
  ACROSS = 12

/** The most copies a segment holds: Unreal's landscape spline segment's (`UpdateSplinePoints`). */
const TILES_PER_SEGMENT_MAX = 20

/** What every slice of one segment reads: the segment, its length table, the source's width and
 *  the settings of its spline. */
export type SliceContext = {
  readonly segment: Float64Array
  readonly table: Float64Array
  readonly sourceWidth: number
  readonly scaleHeight: boolean
  readonly ground: SplineGround | null
}

/** Unreal's half-cosine ease, 0 at 0 and 1 at 1, flat at both. */
const ease = (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x)

/** The scale across at `share` of the segment: each end's width over the source's, 1 where a point
 *  gives none or the source has no width to scale. */
export function acrossAt(c: Pick<SliceContext, 'segment' | 'sourceWidth'>, share: number) {
  const [a, b] = [c.segment[WIDTH], c.segment[WIDTH + 1]]
  const at = (w: number) => (w > 0 && c.sourceWidth > 0 ? w / c.sourceWidth : 1)
  return at(a) + (at(b) - at(a)) * ease(share)
}

/**
 * Where the copies of a segment `length` metres long start and end, as shares of it: `[0, 1]` for
 * one stretched over it; else copies of `copyLength(share)` metres each laid from the start while
 * the next is nearer to fit than to stop, `TILES_PER_SEGMENT_MAX` at most, then all stretched in
 * the same ratio to end at its end. None on a segment of no length.
 */
export function tileShares(length: number, copyLength: (share: number) => number, tile: boolean) {
  if (!(length > 0)) return new Float64Array(0)
  if (!tile) return Float64Array.of(0, 1)
  const starts: number[] = []
  let end = 0
  while (end < 1 && starts.length < TILES_PER_SEGMENT_MAX) {
    const next = copyLength(end) / length
    if (starts.length && 1 - end < end + next - 1) break
    starts.push(end)
    end += next
  }
  return Float64Array.from([...starts, end], (share) => share / end)
}

const scratch = new Float64Array(6)

/** The height `ground` gives at `x`, `z`: none, 0, where it gives no finite number. */
function heightOf(ground: SplineGround, x: number, z: number) {
  const height = ground.heightAt(x, z)
  return Number.isFinite(height) ? height : 0
}

/** The height `ground` gives under the point of `segment` at parameter `t`. */
function groundAt(c: SliceContext, t: number) {
  curvePoint(c.segment, clamp(t, 0, 1), scratch, 3)
  return heightOf(c.ground!, scratch[3], scratch[5])
}

/** The step of parameter over which a ground's slope is measured. */
const SLOPE_STEP = 1 / 1024

/** Slice `share` of the segment `c` reads, into `out` at `at` (`SLICE_NUMBERS`). */
export function sliceAt(c: SliceContext, share: number, out: Float64Array, at: number) {
  const t = parameterAt(c.table, share)
  curvePoint(c.segment, t, out, at)
  curveDerivative(c.segment, t, out, at + DIR)
  if (c.ground) {
    out[at + 1] += heightOf(c.ground, out[at], out[at + 2])
    const [lo, hi] = [Math.max(t - SLOPE_STEP, 0), Math.min(t + SLOPE_STEP, 1)]
    out[at + DIR + 1] += (groundAt(c, hi) - groundAt(c, lo)) / (hi - lo)
  }
  frameAt(c.segment[ROLL] + (c.segment[ROLL + 1] - c.segment[ROLL]) * ease(share), out, at)
  const across = acrossAt(c, share)
  out[at + ACROSS] = across
  out[at + ACROSS + 1] = c.scaleHeight ? across : 1
}

/**
 * The frame of a slice from the way the curve runs (`DIR`, any length): that way made unit, the
 * side up × it — the x axis × it where the curve runs straight up or down —, the up it × the side,
 * then side and up turned by `roll` radians about it, right-handed.
 */
function frameAt(roll: number, out: Float64Array, at: number) {
  let [dx, dy, dz] = [out[at + DIR], out[at + DIR + 1], out[at + DIR + 2]]
  const run = length3(dx, dy, dz)
  ;[dx, dy, dz] = run > 0 ? [dx / run, dy / run, dz / run] : [1, 0, 0]
  // up × dir with up = +y; x × dir where that has no length.
  let [sx, sy, sz] = dz * dz + dx * dx > 1e-18 ? [dz, 0, -dx] : [0, -dz, dy]
  const across = length3(sx, sy, sz)
  ;[sx, sy, sz] = [sx / across, sy / across, sz / across]
  const [ux, uy, uz] = [dy * sz - dz * sy, dz * sx - dx * sz, dx * sy - dy * sx]
  const [cos, sin] = [Math.cos(roll), Math.sin(roll)]
  out.set([dx, dy, dz], at + DIR)
  out.set([cos * sx + sin * ux, cos * sy + sin * uy, cos * sz + sin * uz], at + SIDE)
  out.set([cos * ux - sin * sx, cos * uy - sin * sy, cos * uz - sin * sz], at + UP)
}
