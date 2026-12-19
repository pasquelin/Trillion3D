/**
 * HOW THE CELLS A VIEW WISHES RANK (`source.ts`): the order they load in is by distance, as the
 * scheme says. A loose cell ranks by the squared distance from the eye to its box — on the ground
 * for a grid that lies flat, as its cells are wished, in 3D for one that does not — over the
 * squared radius, at most 1 — the largest when the radius is nearly zero —, times half the cosine
 * of the axis the cells are sorted by with the way from the box to the eye plus a half; a square
 * cell by the squared distance to its centre times its angle factor squared. On the ground, the
 * cell under a view high above ranks first; in 3D, where even a 2D cell is ranked by
 * their content's box —, every cell past the radius below the view would tie at the most, the one
 * under it loading no sooner than any other.
 *
 * Cost: O(1) per cell ranked.
 */
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { slabCut } from '../../../../math/src/geometry/slab.ts'
import { boxGroundDistance } from '../../../../math/src/geometry/boxDistance.ts'
import type { WorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { LoadingCell } from './loadOrder.ts'
import { viewStep } from '../streaming/viewBand.ts'
import { NEARLY_ZERO_SQUARED_LENGTH, type createSourceShape, type ViewPose } from './sourceShape.ts'
import { CENTIMETRES_PER_METRE } from '../../../../sdk-core/src/page/format.ts'

/** The squared length of the axis and the velocity under which it is taken as none. */
const NEARLY_ZERO_SQUARED_AXIS = 1e-8

/** The axis of a view with no heading: every box within reach ranks ahead. */
const NO_AXIS = [0, 0, 0]

const span = new Float64Array(2),
  origin = [0, 0, 0],
  direction = [0, 0, 0],
  point = [0, 0],
  pointsX = new Float64Array(5),
  pointsZ = new Float64Array(5)

/** The smallest angle, over π, between the heading of `pose` and the way to the corners and the
 *  centre `(cx, cz)` of the box `bounds` at `at`, none when the heading's ray across `reach` meets
 *  the box. */
function headingAngle(
  pose: ViewPose,
  toward: ReturnType<typeof createSourceShape>['toward'],
  bounds: ArrayLike<number>,
  at: number,
  cx: number,
  cz: number,
  reach: number,
) {
  const { eye, heading } = pose
  origin[0] = eye[0]
  origin[1] = bounds[at + 1]
  origin[2] = eye[1]
  direction[0] = heading[0] * reach
  direction[2] = heading[1] * reach
  span[0] = 0
  span[1] = 1
  if (slabCut(span, bounds, at, bounds, at + 3, origin, direction)) return 0
  pointsX[0] = pointsX[1] = bounds[at]
  pointsX[2] = pointsX[3] = bounds[at + 3]
  pointsX[4] = cx
  pointsZ[0] = pointsZ[2] = bounds[at + 2]
  pointsZ[1] = pointsZ[3] = bounds[at + 5]
  pointsZ[4] = cz
  let most = 0
  for (let k = 0; k < 5; k++) {
    toward(pointsX[k], pointsZ[k], point)
    most = Math.max(most, heading[0] * point[0] + heading[1] * point[1])
  }
  return Math.acos(clamp(most, -1, 1)) / Math.PI
}

/** What a loose cell's rank reads of the view: its eye on the ground, the axis the cells are sorted
 *  by, the way from a box to the eye in 3D (`gap`, as `gapTo` writes it) and its circle's radius
 *  for a grid of range `range` (`radiusOf`). */
type LooseView = {
  eye: readonly number[]
  rankAxis: readonly number[]
  gap: readonly number[]
  gapTo: (bounds: ArrayLike<number>, at: number) => number
  radiusOf: (range: number) => number
}

/** What ranks a cell: the bounds `bounds` at `at` it streams by, its grid's range `range`, the
 *  record `out` it writes, and `on`, what it is ranked on — its grid for a set of sources, whether
 *  it is wished on the ground for a loose rank. Its arguments named, never a rest: each cell
 *  ranked each frame makes no array. */
export type CellRanked<On> = (
  bounds: ArrayLike<number>,
  at: number,
  range: number,
  out: LoadingCell,
  on: On,
) => LoadingCell

/** A loose cell's rank by distance as `v` sees it — the bounds `bounds` at `at` it streams by, its
 *  grid's range `range`, written in `out`, its grid wished on the `ground` or not —: the squared
 *  distance from the eye to its box — on the `ground` for a grid that lies flat, the distance its
 *  cells are wished by, else in 3D — over the squared radius, at most 1, times half the cosine of
 *  the view's axis with the way from the box to the eye in 3D plus a half — the cosine -1 from
 *  within or on it —; and that squared distance. */
function looseRank(
  v: LooseView,
  bounds: ArrayLike<number>,
  at: number,
  range: number,
  out: LoadingCell,
  ground: boolean,
) {
  const squared = v.gapTo(bounds, at),
    { gap, rankAxis, eye } = v
  const along = rankAxis[0] * gap[0] + rankAxis[1] * gap[1] + rankAxis[2] * gap[2]
  const cosine = squared > 0 ? along / Math.sqrt(squared) : -1
  const near = ground ? boxGroundDistance(bounds, at, eye[0], eye[1]) ** 2 : squared
  const radius = v.radiusOf(range)
  const ratio =
    radius * radius > NEARLY_ZERO_SQUARED_LENGTH ? clamp(near / (radius * radius), 0, 1) : 1
  out.distance = ratio * (cosine * 0.5 + 0.5)
  out.raw = near
  return out
}

/** The ranks of the view `pose` under the settings `streaming` holds as they stand, its circle's
 *  radius for a grid of range `range` `radiusOf`, its distances those of `shape`. */
export function createSourceRank(
  streaming: WorldStreaming,
  pose: ViewPose,
  { toward, gap, gapTo }: Pick<ReturnType<typeof createSourceShape>, 'toward' | 'gap' | 'gapTo'>,
  radiusOf: (range: number) => number,
) {
  const { eye } = pose
  const rankAxis = [0, 0, 0]
  /** The axis the loose cells are sorted by, kept for `loose`: the view's unit `axis`, its average
   *  `velocity` — metres per second, in the cells' frame — added when the settings ask
   *  (`useVelocity`), in centimetres per second, then made unit again, zero
   *  when nearly so. */
  const axisFor = (axis: ArrayLike<number>, velocity: ArrayLike<number>) => {
    const push = streaming.useVelocity ? CENTIMETRES_PER_METRE : 0
    let size = 0
    for (let k = 0; k < 3; k++) size += (rankAxis[k] = axis[k] + velocity[k] * push) ** 2
    const unit = !push ? 1 : size >= NEARLY_ZERO_SQUARED_AXIS ? 1 / Math.sqrt(size) : 0
    for (let k = 0; k < 3; k++) rankAxis[k] *= unit
  }
  const view: LooseView = { eye, rankAxis, gap, gapTo, radiusOf }
  /** The view step (`viewStep`) of the bounds `bounds` at `at` from the eye along the view's axis
   *  in 3D, with the reach `reach`, metres. */
  const step = (bounds: ArrayLike<number>, at: number, reach: number) =>
    viewStep(pose.eye3, pose.headed ? pose.axis3 : NO_AXIS, bounds, at, reach)
  /** `out` given its view band (`viewStep`): from the eye along the view's axis in 3D, the reach
   *  the grid's circle (`radiusOf`), so band 1 holds every cell the view's cone loads. */
  const banded = (out: LoadingCell, bounds: ArrayLike<number>, at: number, range: number) => {
    out.step = step(bounds, at, radiusOf(range))
    return out
  }
  /** A loose cell's rank by distance (`looseRank`). */
  const loose: CellRanked<boolean> = (bounds, at, range, out, ground) =>
    banded(looseRank(view, bounds, at, range, out, ground), bounds, at, range)
  /** A square cell's rank by distance: the squared distance from the eye to its centre times its
   *  angle factor squared — its smallest angle to the heading over π, its corners and centre
   *  tried, unless the heading's ray across the radius meets it, at least a degree's, raised to
   *  `angleWeight` —, and that squared distance alone. */
  const square = (bounds: ArrayLike<number>, at: number, range: number, out: LoadingCell) => {
    const cx = (bounds[at] + bounds[at + 3]) / 2,
      cz = (bounds[at + 2] + bounds[at + 5]) / 2
    const raw = (cx - eye[0]) ** 2 + (cz - eye[1]) ** 2
    let factor = 1
    if (pose.headed && streaming.angleWeight > 0) {
      const angle = headingAngle(pose, toward, bounds, at, cx, cz, radiusOf(range))
      factor = clamp(angle, DEG2RAD, 1) ** streaming.angleWeight
    }
    out.distance = raw * factor * factor
    out.raw = raw
    return banded(out, bounds, at, range)
  }
  return { loose, square, axisFor, step }
}
