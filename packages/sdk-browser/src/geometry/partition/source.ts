/**
 * THE VIEW AS THE STREAMING SOURCE OF A PARTITIONED SCENE, as the partition's scheme says
 * (`TablePartition.scheme`).
 *
 * The camera is the scene's default streaming source (`createStreamingSource`) — each shape of a
 * page's own source is one too, its shape's settings written over the session's, and every source
 * answers at once as one (`sourceSet.ts`) —, its shape set by the
 * session's streaming settings (`WorldStreaming`, `WORLD_STREAMING_SETTINGS`): at its eye, seen
 * from above while the grid lies flat (`PartitionGrid.flat`) or the settings force the ground
 * (`force2D`), its up axis dropped, a circle of each grid's own loading range scaled
 * (`useGridRange`, `rangeScale`), or of one radius for every grid (`radius`), and in both a radius
 * longer by `extraRadius` — a sphere of it while they do not —; a sector of it around the view's
 * axis when the settings ask one (`sector`, `sectorAngle` and `extraAngle`, a whole turn at most).
 * A cell is wished while that shape meets the bounds it streams by (`meets`), and, a sector, not
 * wholly beside or behind it: on `hashSet`'s loose grids, the box around its content within or on
 * the circle, the sector around the view's own axis without its up part — or within or on the
 * sphere, the sector a cone around the view's axis that the box's bounding sphere meets —; on
 * `spatialHash`'s square grids, its square strictly within the circle, the sector around the
 * view's unit heading on the ground, and, when the settings cull by height (`zCulling`), its
 * content's height range meeting the eye's within the radius.
 *
 * The tests of the sector and of the height cull are `sourceShape.ts`'s. What ranks the cells
 * wished and not loaded by distance (`ranked`, `sourceRank.ts`: a loose cell measured as it is
 * wished, on the ground while its grid lies flat) is the scheme's too: the
 * order they load in, and how many load at once, are `loadOrder.ts`'s and `loadSlots.ts`'s.
 *
 * Cost: O(1) per cell tested or ranked.
 */
import { length2 } from '../../../../math/src/vector/vector.ts'
import { boxGroundDistance } from '../../../../math/src/geometry/boxDistance.ts'
import type { WorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type {
  PartitionGrid,
  TablePartition,
} from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import type { LoadingCell } from './loadOrder.ts'
import { createSourceRank, type CellRanked } from './sourceRank.ts'
import { createSourceShape, NO_HEADING, type ViewPose } from './sourceShape.ts'
import { watchSourceSettings } from './sourceSettings.ts'

/** What the view's reach on a grid reads of it (`reachOf`): its loading range, the HLOD level of
 *  the actors it streams, and whether it is a main grid. */
type Reached = Pick<PartitionGrid, 'range' | 'level' | 'main'>

/** A view standing still. */
const NO_VELOCITY = [0, 0, 0]

/** The view stands at `at` looking along the unit `axis`, heading `aim` on the ground; whether
 *  the eye, the axis or the heading moved, `moved` being whether a setting did. */
function movePose(
  pose: ViewPose,
  loose: boolean,
  settingsMoved: boolean,
  at: ArrayLike<number>,
  axis: ArrayLike<number>,
  aim: ArrayLike<number>,
) {
  const { eye, heading, eye3, axis3 } = pose
  let moved = settingsMoved
  for (let k = 0; k < 3; k++) {
    if (eye3[k] !== at[k] || axis3[k] !== axis[k]) moved = true
    eye3[k] = at[k]
    axis3[k] = axis[k]
  }
  eye[0] = at[0]
  eye[1] = at[2]
  // A loose grid's sector keeps the axis as it is, its up part dropped; a square grid's turns
  // the aim to a unit heading on the ground.
  const side = loose ? axis : aim
  const length = length2(side[0], side[2])
  pose.headed = length > NO_HEADING
  const scale = loose ? 1 : pose.headed ? 1 / length : 0
  moved ||= heading[0] !== side[0] * scale || heading[1] !== side[2] * scale
  heading[0] = side[0] * scale
  heading[1] = side[2] * scale
  return moved
}

/** Whether the view's shape for a grid meets the bounds `bounds` at `at` stream by (`meets`). */
function createMeets(
  streaming: WorldStreaming,
  loose: boolean,
  pose: ViewPose,
  shape: ReturnType<typeof createSourceShape>,
  reachOf: (grid: Reached, covered?: boolean) => number,
  solid: (flat: boolean) => boolean,
) {
  const { eye } = pose
  const { valid, besideSector, beyondHeight, gapTo, outsideCone } = shape
  /** Whether the view's shape for `grid` meets the bounds `bounds` at `at` stream by: within or
   *  on its radius in 3D and not outside its cone — a loose cell's content box on a grid that
   *  does not lie flat —; else on the ground within or on it — a loose cell's —, or strictly
   *  within it, and its content's height range meeting the eye's within it when the settings
   *  cull by height — a square cell's —, and not beside its sector. A main grid's cell no HLOD 0
   *  cell `covered` keeps its own radius (`reachOf`). */
  return (
    bounds: ArrayLike<number>,
    at: number,
    grid: Reached & Pick<PartitionGrid, 'flat'>,
    covered = true,
  ) => {
    const { flat } = grid
    const radius = reachOf(grid, covered)
    if (!valid(radius)) return false
    if (solid(flat)) return gapTo(bounds, at) <= radius * radius && !outsideCone(bounds, at)
    const away = boxGroundDistance(bounds, at, eye[0], eye[1])
    if (!(loose ? away <= radius : away < radius)) return false
    if (!loose && streaming.zCulling && beyondHeight(bounds, at, radius)) return false
    return !besideSector(bounds, at)
  }
}

/**
 * The view as the source for a partition of `scheme` whose grids (`hlod.grids`) lie flat or not,
 * under the settings `streaming` holds as they stand — read at each test, so a setting changed
 * takes from the next frame —, set each frame (`set`): its eye and the unit axis of its view, both
 * in the cells' frame. A flat loose grid's sector, or one the settings force to the ground
 * (`force2D`), turns around that axis with its up part dropped, unscaled; one that does not lie
 * flat around the axis itself; a square grid's around its unit heading on the ground, glTF's `+Y`
 * up dropped, which a view looking straight down takes from its up vector (`aimOf`).
 */
export function createStreamingSource(streaming: WorldStreaming, { scheme, hlod }: Streamed) {
  const loose = scheme === 'hashSet'
  const { solid, ground } = createGround(streaming, loose, hlod)
  const pose = restingPose()
  const shape = createSourceShape(streaming, loose, pose)
  const radiusOf = (range: number) => radiusIn(streaming, range)
  const reachOf = (grid: Reached, covered = true) => reachIn(streaming, hlod.grids, grid, covered)
  const rank = createSourceRank(streaming, pose, shape, radiusOf)
  /** Whether a setting `meets` reads changed since the last `set`: what moves `revision` with the
   *  eye and the axis. */
  const settingsMoved = watchSourceSettings(streaming)
  const meets = createMeets(streaming, loose, pose, shape, reachOf, solid)
  let revision = 0
  return {
    /** The view stands at `eye` looking along the unit `axis`, heading `aim` on the ground — the
     *  axis, but for a view looking straight down or up (`aimOf`) — and moving at `velocity`
     *  metres per second, all in the cells' frame. */
    set(
      at: ArrayLike<number>,
      axis: ArrayLike<number>,
      aim = axis,
      velocity: ArrayLike<number> = NO_VELOCITY,
    ) {
      if (movePose(pose, loose, settingsMoved(), at, axis, aim)) revision++
      rank.axisFor(axis, velocity)
    },
    /** Advances whenever what `meets` reads moved at a `set`: the eye, the axis or a setting. What
     *  it said at one revision it says at the same revision again. */
    get revision() {
      return revision
    },
    /** How far the view reaches on a grid (`reachOf`). */
    radius: reachOf,
    /** The farthest the view reaches on any cell of a grid: a main grid's covered by an HLOD 0
     *  cell or not (`reachOf`). */
    farthest: (grid: Reached) =>
      grid.main ? Math.max(reachOf(grid), reachOf(grid, false)) : reachOf(grid),
    /** Whether the shape turns with the view: a sector, the view headed or a grid not flat — what
     *  it meets then moves with the view's axis, the eye standing. */
    turns: () => (pose.headed || !ground()) && shape.sectored(),
    /** Whether the view's shape for a grid meets the bounds `bounds` at `at` stream by. */
    meets,
    /** The camera's view step (`viewStep`) of the bounds `bounds` at `at`, with the reach `reach`
     *  metres: where they stand to the view as the session's first image reads it. */
    viewStep: rank.step,
    /** What ranks the bounds `bounds` at `at` stream by, of a grid of loading range `range` —
     *  `grid`, if named —, by distance (`LoadingCell`), as the scheme says (`sourceRank.ts`): a
     *  loose cell measured as it is wished (`ground`); its arguments named, never a rest. */
    ranked: (
      bounds: ArrayLike<number>,
      at: number,
      range: number,
      out: LoadingCell,
      grid?: Pick<PartitionGrid, 'flat'>,
    ) =>
      loose
        ? rank.loose(bounds, at, range, out, ground(grid))
        : rank.square(bounds, at, range, out),
  }
}

/** How the cells of a partition (`hlod`'s grids, read at each ask) are wished: in 3D by a sphere
 *  (`solid`: a loose grid that does not lie `flat`, the settings not forcing the ground), or on the
 *  ground (`ground`, of `grid`, or of every grid, none named). A loop, not a callback: a turn and a
 *  rank ask it each frame, and make nothing. */
const createGround = (streaming: WorldStreaming, loose: boolean, hlod: Streamed['hlod']) => {
  const solid = (flat: boolean) => loose && !flat && !streaming.force2D
  const ground = (grid?: Pick<PartitionGrid, 'flat'>) => {
    if (grid) return !solid(grid.flat)
    const { grids } = hlod
    for (let at = 0; at < grids.length; at++) if (solid(grids[at].flat)) return false
    return true
  }
  return { solid, ground }
}

/** What the view streams (`createStreamingSource`): the partition's scheme, and its grids, each
 *  lying flat or not. */
type Streamed = Pick<TablePartition, 'scheme'> & {
  hlod: { grids: readonly (Reached & Pick<PartitionGrid, 'flat'>)[] }
}

/** A view standing nowhere yet, its eye and axis set at its first frame. */
const restingPose = (): ViewPose => ({
  eye: [0, 0],
  heading: [0, 0],
  eye3: [0, 0, 0],
  axis3: [0, 0, 0],
  headed: false,
})

/** The circle's radius under `streaming` for a grid of loading range `range`, its extra radius
 *  added. */
const radiusIn = (streaming: WorldStreaming, range: number) =>
  (streaming.useGridRange ? range * streaming.rangeScale : streaming.radius) + streaming.extraRadius

/** How far the view reaches under `streaming` on `grid` of `grids`: its circle's radius, but for an
 *  HLOD level forced (`hlodForcedLevel`): a grid finer than that level reaches nowhere, its cells
 *  never wished, so the forced level stands where they would; the objects forced (0), every grid
 *  above HLOD 0 reaches nowhere and a main grid as far as the farthest grid of HLOD 0, its objects
 *  standing where their HLOD 0 actors would. A main grid's cell no HLOD 0 cell `covered` — its
 *  objects in no HLOD layer — keeps its own radius whatever is forced: nothing stands in its
 *  place. */
function reachIn(
  streaming: WorldStreaming,
  grids: readonly Reached[],
  grid: Reached,
  covered: boolean,
) {
  const forced = streaming.forcedLevel
  if (forced < 0 || (grid.main && !covered)) return radiusIn(streaming, grid.range)
  if (forced > 0) return grid.level < forced ? 0 : radiusIn(streaming, grid.range)
  // The objects forced: no stand-in above HLOD 0; an HLOD 0 grid still loads its cells' objects.
  if (grid.level > 0) return 0
  if (!grid.main) return radiusIn(streaming, grid.range)
  let farthest = radiusIn(streaming, grid.range)
  for (const other of grids)
    if (other.level === 0) farthest = Math.max(farthest, radiusIn(streaming, other.range))
  return farthest
}

/** The eyes the walks read besides the camera's, in the cells' frame, `x y z` each, `count` of
 *  them, and whether the camera's own counts (`sourceSet.ts`). */
export type SourceEyes = { view: boolean; eyes: Float64Array; count: number }

/** A source as the plan, the walks and the HLOD cells read it: the camera's, or every source at
 *  once (`sourceSet.ts`), which ranks a cell by the sources that meet it on its `grid`, walks the
 *  eyes of the page's sources beside the camera's (`others`; none, the camera's alone), and says
 *  whether some ask the cells activated and some only loaded (`splits`) — each cell then activated
 *  by those that meet it (`activates`); none, every cell is in the one state they ask. */
export type StreamingSource = Omit<ReturnType<typeof createStreamingSource>, 'ranked'> & {
  ranked: CellRanked<Reached & Pick<PartitionGrid, 'flat' | 'name'>>
  readonly others?: SourceEyes
  readonly splits?: boolean
  activates?: ReturnType<typeof createStreamingSource>['meets']
}
