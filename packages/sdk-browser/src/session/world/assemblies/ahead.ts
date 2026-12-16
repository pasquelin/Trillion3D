/**
 * WHERE A WORLD'S CELLS ARE MERGED AHEAD OF THE VIEW (`stepping.ts`): a cell's merge — its first,
 * or again once it changed — begins while the camera sees its box or the view's streaming reaches
 * it: the camera as the scene's default streaming source (`../../../geometry/partition/source.ts`),
 * at the world streaming settings' defaults (`resolveWorldStreaming`: 100 m, no sector), a cell of
 * an assembly wished as a loose cell of a grid not lying flat. Out of view and far, its placements
 * draw themselves meanwhile, culled. The cells so reached merge nearer first, by the rank that
 * streaming loads a loose cell by (`StreamingSource.ranked`): the squared distance over the squared
 * radius, those ahead of the view before those behind it. A merge holds no frame: the cell's
 * placements draw it till its merged mesh is resident. A quiet cell the view does not reach is set
 * aside (`AssemblyState.far`) and tested again only once the view may reach it (`rewalk`): its eye
 * moved a sixteenth of its reach, a plane of its frustum turned as far at that reach, or the view
 * came to rest at a pose those cells were not all tested at — never while it stands still.
 *
 * Cost: O(1) a step for the view, O(1) per cell tested or ranked; a cell's box is measured once a
 * version, over its placements' world boxes.
 */
import type { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { resolveWorldStreaming } from '../../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createStreamingSource } from '../../../geometry/partition/source.ts'
import type { LoadingCell } from '../../../geometry/partition/loadOrder.ts'
import {
  FRUSTUM_PLANE_VALUES,
  frustumPlanesFromMatrix,
} from '../../../../../math/src/geometry/frustum/frustum.ts'
import { frustumExcludesBox } from '../../../../../math/src/geometry/frustum/box.ts'
import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import { sameRange } from '../../../../../math/src/matrix/matrixElements.ts'
import {
  BOX_VALUES,
  boxEmpty,
  boxExpandByPoint,
  boxIsEmpty,
  boxTransform,
  boxUnionBox,
} from '../../../../../math/src/geometry/box.ts'
import { readHostBox } from '../../../scene/host/world/bounds.ts'
import { resolveCameraWorld } from '../../../camera/world.ts'
import { cameraForward } from '../../../camera/forward.ts'
import { standsAt, type Cell } from './cells.ts'

/** The share of the view's reach its eye moves, and the turn of a plane of its frustum in radians
 *  (about the distance its unit normal moves), past which the cells it did not reach are tested
 *  again (`rewalk`): the turn moves the frustum's sides as far, at the reach, as the move does. */
const REWALK_SHARE = 1 / 16

/** The numbers a view's pose is told by: its frustum's planes, then its eye. */
const POSE_VALUES = FRUSTUM_PLANE_VALUES + 3

/** Whether the poses `a` and `b` hold the same numbers — never where either holds a NaN. */
const samePose = (a: Float64Array, b: Float64Array) => sameRange(a, b, POSE_VALUES)

/** The view a world's cells merge ahead of: its camera, whose world and projection are read at
 *  each step. */
export type AssemblyView = ReturnType<typeof createAssemblyView>

/** A placement's box, in its geometry's frame then in the world: one for every cell measured. */
const placed = new Float64Array(BOX_VALUES)

/** The box of `cell`'s placements, measured once a version (`Cell.box`): each one's geometry's box
 *  (measured once, kept on the geometry) under its world, as the engine bounds a host object
 *  (`../../../scene/host/world/bounds.ts`) — a long mesh whose pivot lies out of view and far is
 *  reached where it draws —, the point it stands at for a geometry of no vertex. */
function boxOf(cell: Cell) {
  const box = (cell.box ??= new Float64Array(BOX_VALUES))
  if (cell.boxed === cell.version) return box
  cell.boxed = cell.version
  boxEmpty(box, 0)
  for (const mesh of cell.members) {
    const { geometry } = mesh
    readHostBox(geometry.boundingBox ?? geometry.computeBoundingBox(), placed, 0)
    if (boxIsEmpty(placed, 0)) {
      const [x, y, z] = standsAt(mesh)
      boxExpandByPoint(box, 0, x, y, z)
      continue
    }
    boxTransform(placed, 0, placed, 0, mesh.matrixWorld.elements)
    boxUnionBox(box, 0, placed)
  }
  return box
}

/** Whether `pose`'s eye moved farther than `step` from `walked`'s, or a plane of its frustum turned
 *  past `REWALK_SHARE` — each test written `!(… <= …)`, so a pose of NaN moved. */
function movedPast(pose: Float64Array, walked: Float64Array, step: number) {
  const x = pose[FRUSTUM_PLANE_VALUES] - walked[FRUSTUM_PLANE_VALUES],
    y = pose[FRUSTUM_PLANE_VALUES + 1] - walked[FRUSTUM_PLANE_VALUES + 1],
    z = pose[FRUSTUM_PLANE_VALUES + 2] - walked[FRUSTUM_PLANE_VALUES + 2]
  if (!(x * x + y * y + z * z <= step * step)) return true
  for (let p = 0; p < FRUSTUM_PLANE_VALUES; p += 4) {
    const a = pose[p] - walked[p],
      b = pose[p + 1] - walked[p + 1],
      c = pose[p + 2] - walked[p + 2]
    if (!(a * a + b * b + c * c <= REWALK_SHARE * REWALK_SHARE)) return true
  }
  return false
}

/** When the cells a view did not reach are tested again (`rewalk`), told by its pose at each step:
 *  its frustum's planes then its eye, written into `pose` before `posed`; `step`, the move of its
 *  eye past which they are. */
function createRewalk(step: number) {
  // The pose now, at the step before and when the cells it did not reach were last tested: none
  // yet, NaN equals no pose.
  const pose = new Float64Array(POSE_VALUES),
    last = new Float64Array(POSE_VALUES).fill(NaN),
    walked = new Float64Array(POSE_VALUES).fill(NaN)
  /** Whether the view stands as it stood at the step before. */
  let still = false
  /** Whether a cell was set aside since the last rewalk at a pose other than `walked`
   *  (`setAside`): never tested there, it is once the view rests, wherever it rests. */
  let asideElsewhere = false
  /** Whether the view may reach a cell it did not at its pose `walked`: it came to rest elsewhere,
   *  or at rest finds a cell set aside elsewhere, or it moved or turned past them (`movedPast`). */
  const movedFromWalked = () =>
    (still && asideElsewhere) ||
    (!samePose(pose, walked) && (still || movedPast(pose, walked, step)))
  return {
    pose,
    /** `pose` is the view's now: whether it stands as it stood at the step before. */
    posed() {
      still = samePose(pose, last)
      last.set(pose)
    },
    /** Whether the cells it did not reach when it last tested them (`AssemblyState.far`) are to be
     *  tested again now (`movedFromWalked`) — true, the pose they are tested at is the one it
     *  stands at; `none`: there are none, and every cell set aside from now on is tested at it. */
    rewalk(none: boolean) {
      if (!none && !movedFromWalked()) return false
      walked.set(pose)
      asideElsewhere = false
      return !none
    },
    /** A cell it does not reach set aside at the pose it stands at now (`AssemblyState.far`): one
     *  past the pose they were tested at — the view passing there for a step, back at that pose
     *  after it — is tested again once the view rests (`movedFromWalked`). */
    setAside() {
      if (!samePose(pose, walked)) asideElsewhere = true
    },
  }
}

/** The view of the camera `cameraNow` answers the cells of a world merge ahead of: the one the
 *  world draws from at each frame. */
export function createAssemblyView(cameraNow: () => Camera) {
  const streaming = resolveWorldStreaming()
  // A cell of an assembly stands on no grid of a partition: the main one of a loose grid, its range
  // the view's own radius, wished in 3D.
  const grid = { range: streaming.radius, level: 0, main: true, flat: false }
  const source = createStreamingSource(streaming, { scheme: 'hashSet', hlod: { grids: [grid] } })
  const clip = new Float64Array(MATRIX_VALUES),
    axis = [0, 0, 0]
  const walks = createRewalk(source.radius(grid) * REWALK_SHARE)
  const planes = walks.pose.subarray(0, FRUSTUM_PLANE_VALUES),
    eye = walks.pose.subarray(FRUSTUM_PLANE_VALUES)
  const ranked: LoadingCell = { key: 0, extent: 0, level: 0, priority: 0, distance: 0, raw: 0 }
  return {
    /** The camera as it stands now: its frustum, its eye and the way it looks. */
    set() {
      const camera = cameraNow()
      const world = resolveCameraWorld(camera).matrixWorld.elements
      multiplyMatrix4(clip, camera.projectionMatrix.elements, camera.matrixWorldInverse.elements)
      frustumPlanesFromMatrix(planes, clip)
      for (let k = 0; k < 3; k++) eye[k] = world[12 + k]
      source.set(eye, cameraForward(axis, world))
      walks.posed()
    },
    rewalk: walks.rewalk,
    setAside: walks.setAside,
    /** Whether the camera sees `cell` or the view's streaming reaches it: its merge may begin. */
    reaches(cell: Cell) {
      const b = boxOf(cell)
      return (
        !frustumExcludesBox(planes, b[0], b[1], b[2], b[3], b[4], b[5]) || source.meets(b, 0, grid)
      )
    },
    /** `cell`'s rank by distance, the lower merged first (`StreamingSource.ranked`). */
    rank: (cell: Cell) => source.ranked(boxOf(cell), 0, grid.range, ranked).distance,
  }
}
