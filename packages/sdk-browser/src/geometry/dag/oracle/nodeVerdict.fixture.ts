// The kernel's verdict on a cut node and its floor, in JavaScript over the frames of `math.fixture.ts`.
import { frustumExcludesBox } from '../../../../../math/src/geometry/frustum/box.ts'
import { DAG_NODE_FLOATS, type PackedDag } from '../types.ts'
import {
  NODE_CEIL,
  NODE_CHILD_COUNT,
  NODE_FIRST_PAGE,
  NODE_FLOOR,
  NODE_MAX,
  NODE_MIN,
  NODE_PAGE_COUNT,
  NODE_SPHERE,
  TREE_DRAW_FAR,
  TREE_DRAW_NEAR,
} from '../nodeLayout.ts'
import { projectedError, reachShows, type DagViewFrames } from './math.fixture.ts'
import { outsideDrawDistances } from '../drawDistanceOracle.fixture.ts'
import { REQUEST_CATEGORY, REQUEST_PRIORITY_MAX, REQUEST_PRIORITY_MIN } from '../request/request.ts'
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { maxOf, minOf } from '../../../../../math/src/sequence/lists.ts'
import { standInDrawn, type StandInCut } from './predicates.fixture.ts'
import { transformAffinePoint } from '../../../../../math/src/vector/vector.ts'
import { subtract } from '../../../../../math/src/vector/vectorTuple.ts'

/** The reach of error word `word` of node `n` read by placement `w`, in pixels, at its LOD ball's
 *  smallest edge scale (`edge` 0) or its largest (1): the replacement ceiling the descent compares
 *  to the threshold (`dagNodeVerdict`) and a kept leaf's request priority reads
 *  (`dagLeafPriority`), the floor at its largest (`dagNodeFloor`). */
function projectedNodeError(
  f: DagViewFrames,
  nodes: ArrayLike<number>,
  n: number,
  w: number,
  word = NODE_CEIL,
  edge: 0 | 1 = 0,
) {
  const base = n * DAG_NODE_FLOATS
  return projectedError(
    nodes[base + word],
    nodes[base + NODE_SPHERE],
    nodes[base + NODE_SPHERE + 1],
    nodes[base + NODE_SPHERE + 2],
    nodes[base + NODE_SPHERE + 3],
    f.views[w],
    f.scales[w],
    f.focal,
    f.near,
    f.perspective,
    edge,
  )
}

/** Kernel verdict on a cut node read by placement `w` (`../shader/levelWgsl.ts`, `levelStep`):
 *  `-1` rejected — outside the trunk, or whose subtree replacement is not yet too coarse —,
 *  otherwise the number of children it opens, `0` meaning a kept leaf. */
export function dagNodeVerdict(
  f: DagViewFrames,
  nodes: ArrayLike<number>,
  ints: Uint32Array,
  n: number,
  w: number,
) {
  const base = n * DAG_NODE_FLOATS
  if (
    frustumExcludesBox(
      f.planes[w],
      nodes[base + NODE_MIN],
      nodes[base + NODE_MIN + 1],
      nodes[base + NODE_MIN + 2],
      nodes[base + NODE_MAX],
      nodes[base + NODE_MAX + 1],
      nodes[base + NODE_MAX + 2],
    )
  )
    return -1
  if (nodes[base + NODE_CEIL] >= 0 && !reachShows(projectedNodeError(f, nodes, n, w), f.pixelError))
    return -1
  return ints[base + NODE_CHILD_COUNT]
}

/** The request priority word of kept leaf `n` read by placement `w` (`leafPriority`,
 *  `../shader/error.ts`): the error its pages replace, its reach over the threshold — one or more
 *  for a leaf the cut keeps —, unbounded without a ceiling; the float's bits under the camera's
 *  category (`requestPriority`). */
export function dagLeafPriority(f: DagViewFrames, nodes: ArrayLike<number>, n: number, w: number) {
  const reach =
    nodes[n * DAG_NODE_FLOATS + NODE_CEIL] >= 0
      ? projectedNodeError(f, nodes, n, w) / f.pixelError
      : Infinity
  return requestPriority(reach)
}

/** The CPU mirror of `requestPriority` (`../shader/error.ts`): the camera's category in the top two
 *  bits, the single-precision bits of `priority` below them, within the range the host's heap
 *  keeps (`../request/request.ts`). */
const requestPriority = (priority: number) =>
  clamp(
    ((REQUEST_CATEGORY << 30) | (f32Bits(priority) >>> 2)) >>> 0,
    REQUEST_PRIORITY_MIN,
    REQUEST_PRIORITY_MAX,
  )

/**
 * Whether leaf `n` of placement `w` is OPEN: a cluster of it waits on a finer group not resident, by
 * `childReady`, a flag a packed page; with none given none waits, as the oracle's cut rule holds
 * every page resident then. The kernel reads its pages' bits (`../shader/descentShape.ts`,
 * `leafClosed`).
 */
export function leafOpen(
  packed: Pick<PackedDag, 'pageIndex'>,
  ints: Uint32Array,
  n: number,
  w: number,
  childReady?: ArrayLike<number>,
) {
  const base = n * DAG_NODE_FLOATS
  if (!childReady || ints[base + NODE_CHILD_COUNT] > 0) return false
  const first = packed.pageIndex.baseOfRoot[w] + ints[base + NODE_FIRST_PAGE]
  for (let k = 0; k < ints[base + NODE_PAGE_COUNT]; k++) if (!childReady[first + k]) return true
  return false
}

/**
 * A leaf's error FLOOR, projected as the kernel projects it (`../shader/floorWgsl.ts`,
 * `floorPrunes`) at its LOD ball's largest edge scale: above the threshold none of its clusters is
 * fine enough and the cut takes none. An inner node, an `open` leaf (`leafOpen`) — it holds a
 * cluster whose finer group is not resident, which the cut rule may draw whatever its error —, and
 * a floor of no error (`floorApplies`) return zero, so never prune.
 */
export function dagNodeFloor(
  f: DagViewFrames,
  nodes: ArrayLike<number>,
  ints: Uint32Array,
  n: number,
  w: number,
  open: boolean,
) {
  const base = n * DAG_NODE_FLOATS
  if (open || ints[base + NODE_CHILD_COUNT] > 0 || !(nodes[base + NODE_FLOOR] > 0)) return 0
  return projectedNodeError(f, nodes, n, w, NODE_FLOOR, 1)
}

/** The kernel's verdict on a cell or a group of the placement tree
 *  (`../shader/placementTreeWgsl.ts`, `treeStep`): `-1` when its world box, the eye taken off it,
 *  leaves the render-frame frustum, otherwise the number of children it opens. */
export function dagTreeVerdict(
  f: DagViewFrames,
  nodes: ArrayLike<number>,
  ints: Uint32Array,
  n: number,
) {
  const base = n * DAG_NODE_FLOATS,
    [x, y, z] = f.cameraWorld
  const lo = base + NODE_MIN,
    hi = base + NODE_MAX
  if (
    frustumExcludesBox(
      f.viewPlanes,
      nodes[lo] - x,
      nodes[lo + 1] - y,
      nodes[lo + 2] - z,
      nodes[hi] - x,
      nodes[hi + 1] - y,
      nodes[hi + 2] - z,
    )
  )
    return -1
  // The distances its placements are drawn at, where they name some (a cell holds none).
  const eye = [x, y, z]
  if (
    outsideGroupDrawDistance(
      nodes[base + TREE_DRAW_NEAR],
      nodes[base + TREE_DRAW_FAR],
      eye.map((e, a) => nodes[lo + a] - e),
      eye.map((e, a) => nodes[hi + a] - e),
    )
  )
    return -1
  return ints[base + NODE_CHILD_COUNT]
}

/**
 * The kernel's verdict on the distances a placement is drawn at (`outsideDrawDistance`,
 * `../shader/drawDistanceWgsl.ts`): whether the sphere of its root's bounds `lo`–`hi` (in the
 * placement's space), at the pose `world` (column-major, in doubles) seen from `eye`, lies wholly
 * out of `distance` times `scale` — the sphere's radius the box's half diagonal at the pose's
 * greatest scale held to the half diagonal of the box the pose makes of it, none for one instance
 * of an instanced mesh. None for a placement that names no distance.
 */
export function outsideRootDrawDistance(
  distance: { min: number; max: number; perInstance: boolean } | undefined,
  world: ArrayLike<number>,
  eye: readonly number[],
  lo: ArrayLike<number>,
  hi: ArrayLike<number>,
  scale = 1,
) {
  if (!distance) return false
  const centre = [0, 1, 2].map((a) => 0.5 * (lo[a] + hi[a])),
    half = [0, 1, 2].map((a) => 0.5 * (hi[a] - lo[a]))
  const away = subtract(
    transformAffinePoint([0, 0, 0], world, centre[0], centre[1], centre[2]),
    eye,
  )
  let radius = 0
  if (!distance.perInstance) {
    const rows = [0, 1, 2].map((i) => world[i] ** 2 + world[4 + i] ** 2 + world[8 + i] ** 2),
      extent = [0, 1, 2].map(
        (i) =>
          Math.abs(world[i]) * half[0] +
          Math.abs(world[4 + i]) * half[1] +
          Math.abs(world[8 + i]) * half[2],
      )
    radius = Math.min(Math.hypot(...half) * Math.sqrt(maxOf(rows)), Math.hypot(...extent))
  }
  return outsideDrawDistances(Math.hypot(...away), radius, distance.min, distance.max, scale)
}

/**
 * The kernel's verdict on the group above the root of an instance of an assembly
 * (`outsideRootParent`, `../shader/rootParentWgsl.ts`): whether `error`, projected through the ball
 * `sphere` — centre then radius, in the placement's space — read by placement `w`, is under the
 * threshold: nothing of the instance is visited, the group's own clusters draw. The comparison of
 * `dagNodeVerdict`'s ceiling, an error that shows being one the cut still needs finer. Then, as
 * the kernel does, the stand-in its `STAND_IN_WORD` names proven drawn by the cut (`standIn`,
 * `standInDrawn`); none given, an assembly compiled into the scene, which needs no proof.
 */
export function outsideRootParent(
  f: Pick<DagViewFrames, 'views' | 'scales' | 'focal' | 'near' | 'perspective' | 'pixelError'>,
  w: number,
  error: number,
  sphere: ArrayLike<number>,
  standIn?: { word: number; cut: StandInCut },
) {
  const [x, y, z, radius] = [0, 1, 2, 3].map((k) => sphere[k])
  const projected = projectedError(
    error,
    x,
    y,
    z,
    radius,
    f.views[w],
    f.scales[w],
    f.focal,
    f.near,
    f.perspective,
  )
  if (reachShows(projected, f.pixelError)) return false
  return !standIn || standInDrawn(standIn.word, standIn.cut)
}

/**
 * The kernel's verdict on a group's draw distances (`outsideGroupDrawDistance`): whether no
 * placement of the box `low`–`high`, from the eye, can lie within `near` and `far` — the box's
 * centre's distance, nearer or farther by twice the half diagonal: a point of the box and the
 * sphere of a placement about it, which the clamp of `drawSphereRadius` holds within the half
 * diagonal of its own box. The nearest is taken at the smaller of the two `scales` (the instances'
 * and the objects' of their own), the farthest at the larger. A `far` of 0 or less names none, and
 * so do distances that leave nothing between them. A cut in one pass (`twoPass` false) tests none.
 */
export function outsideGroupDrawDistance(
  near: number,
  far: number,
  low: ArrayLike<number>,
  high: ArrayLike<number>,
  scales: readonly [number, number] = [1, 1],
  twoPass = true,
) {
  if (!(far > 0) || !twoPass || near >= far) return false
  const centre = [0, 1, 2].map((a) => 0.5 * (low[a] + high[a])),
    slack = Math.hypot(...[0, 1, 2].map((a) => high[a] - low[a]))
  const away = Math.hypot(...centre)
  return (
    outsideDrawDistances(away, slack, 0, far, maxOf(scales)) ||
    outsideDrawDistances(away, slack, near, 0, minOf(scales))
  )
}

/** The distances a placement is drawn at, or a group's, as the words that hold them name them
 *  (`DRAW_NEAR_WORD`, `TREE_DRAW_NEAR`; an object's `min` and `max`): the nearest and the farthest,
 *  the farthest 0 for none. */
export type DrawDistances = { near: number; far: number }

/**
 * The refit's draw distances of a group over its placements' (`fitGroup`,
 * `../tree/treeRefitWgsl.ts`): the nearest of their nearest and the farthest of their farthest;
 * both 0 as soon as one placement names none — it is drawn at every distance — or when there is
 * none.
 */
export function fitDrawDistances(members: readonly DrawDistances[]): DrawDistances {
  if (!members.length || members.some((member) => !(member.far > 0))) return { near: 0, far: 0 }
  return {
    near: minOf(members.map((member) => member.near)),
    far: maxOf(members.map((member) => member.far)),
  }
}
