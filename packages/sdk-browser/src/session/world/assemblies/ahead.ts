/**
 * WHERE A WORLD'S CELLS ARE MERGED AHEAD OF THE VIEW (`stepping.ts`): a cell's merge — its first,
 * or again once it changed — begins while the camera sees its box or the view's streaming reaches
 * it: the camera as the scene's default streaming source (`../../../geometry/partition/source.ts`),
 * at the world streaming settings' defaults (`resolveWorldStreaming`: 100 m, no sector), a cell of
 * an assembly wished as a loose cell of a grid not lying flat. Out of view and far, its placements
 * draw themselves meanwhile, culled. The cells so reached merge nearer first, by the rank that
 * streaming loads a loose cell by (`StreamingSource.ranked`): the squared distance over the squared
 * radius, those ahead of the view before those behind it. A merge holds no frame: the cell's
 * placements draw it till its merged mesh is resident.
 *
 * Cost: O(1) a step for the view, O(1) per cell tested or ranked; a cell's box is measured once a
 * version, over its placements' points.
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
import { length3 } from '../../../../../math/src/vector/vector.ts'
import { BOX_VALUES, boxEmpty, boxExpandByPoint } from '../../../../../math/src/geometry/box.ts'
import { resolveCameraWorld } from '../../../camera/world.ts'
import { standsAt, type Cell } from './cells.ts'

/** The view a world's cells merge ahead of: its camera, whose world and projection are read at
 *  each step. */
export type AssemblyView = ReturnType<typeof createAssemblyView>

/** The box of `cell`'s placements, measured once a version (`Cell.box`): the points they stand
 *  at. */
function boxOf(cell: Cell) {
  const box = (cell.box ??= new Float64Array(BOX_VALUES))
  if (cell.boxed === cell.version) return box
  cell.boxed = cell.version
  boxEmpty(box, 0)
  for (const mesh of cell.members) {
    const [x, y, z] = standsAt(mesh)
    boxExpandByPoint(box, 0, x, y, z)
  }
  return box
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
    planes = new Float64Array(FRUSTUM_PLANE_VALUES),
    eye = [0, 0, 0],
    axis = [0, 0, 0]
  const ranked: LoadingCell = { key: 0, extent: 0, level: 0, priority: 0, distance: 0, raw: 0 }
  return {
    /** The camera as it stands now: its frustum, its eye and the way it looks. */
    set() {
      const camera = cameraNow()
      const world = resolveCameraWorld(camera).matrixWorld.elements
      multiplyMatrix4(clip, camera.projectionMatrix.elements, camera.matrixWorldInverse.elements)
      frustumPlanesFromMatrix(planes, clip)
      for (let k = 0; k < 3; k++) {
        eye[k] = world[12 + k]
        axis[k] = -world[8 + k]
      }
      const length = length3(axis[0], axis[1], axis[2]) || 1
      for (let k = 0; k < 3; k++) axis[k] /= length
      source.set(eye, axis)
    },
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
