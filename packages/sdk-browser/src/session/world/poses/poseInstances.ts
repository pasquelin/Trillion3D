import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Seat } from '../batches.ts'
import type { PageInstancedMesh } from '../../../geometry/pages/pageMesh.ts'
import type { PlacementLink } from '../../../placement/compose/gpuCompose.ts'
import { createChangedRuns } from '../../../geometry/residency/ranges.ts'
import { isInstancedNode } from '../../../scene/host/graph/kinds.ts'
import { rootedUnder } from '../../../scene/host/world/rooted.ts'
import { nodeCasting } from '../../../visibility/shader/castingMark.ts'
import { offsetSwitchesOf } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { dropInstanceMarks, dropLink, NONE, type PoseFrame, type PoseState } from './poseState.ts'
import { writeInstances } from './poseSeat.ts'

/**
 * AN INSTANCED MESH'S ROWS, COMPOSED UNDER ITS OWN WORLD.
 *
 * Its rows are its placements, each its world times the placement's matrix (`writeInstances`).
 * Written whole, they are linked to its world, each at its placement's matrix, as a model's rows
 * are to the model's (`PoseComposer`): from then on a move sends its world alone, whatever the
 * number of placements. Placements written are written again alone, their new matrices linked; a
 * flip of what every row carries — drawn or not, how it casts — writes them whole. Without a
 * composer, every write is the CPU's.
 */

/** The links of placements `from` to `to`: each row at its placement's matrix, a view read during
 *  the call. */
function instanceLinks(mesh: PageInstancedMesh, seat: Seat, from: number, to: number) {
  const rows = seat.batch.rows!,
    matrices = mesh.instanceMatrix.array
  const links: PlacementLink[] = []
  for (let at = from; at <= to; at++)
    links.push({ rows, index: seat.row + at, local: matrices.subarray(at * 16, at * 16 + 16) })
  return links
}

/** Writes `mesh`'s rows whole and links them under its world, when the session composes. The
 *  CPU writes every matrix still: the placement tree orders the placements by them and boxes them
 *  first (`placementTree.ts`). The update ranges a hand write named after its `needsUpdate` are
 *  spent with it. */
function writeWhole(
  state: PoseState,
  frame: PoseFrame,
  mesh: PageInstancedMesh,
  seat: Seat,
  shown: boolean,
) {
  const last = mesh.instanceMatrix.count - 1
  dropInstanceMarks(state, mesh as Object3D as Mesh)
  mesh.instanceMatrix.clearUpdateRanges()
  writeInstances(state, mesh, seat, shown, 0, last)
  const { composer } = frame
  if (!composer || last < 0) {
    dropLink(state, mesh)
    return
  }
  composer.link(mesh, mesh.matrixWorld.elements, instanceLinks(mesh, seat, 0, last), true)
  state.composed.set(mesh, shown)
  state.composedCasting.set(mesh, nodeCasting(mesh))
  state.composedDistance.set(mesh, offsetSwitchesOf(mesh).maxDrawDistance)
}

/**
 * A moved instanced mesh: linked under the session's composition, drawn, casting and drawn within a
 * distance as it was, its world sent alone, no row written; otherwise written whole (`writeWhole`).
 */
export function writeInstanced(
  state: PoseState,
  frame: PoseFrame,
  mesh: PageInstancedMesh,
  seat: Seat,
  shown: boolean,
) {
  // Rows not held yet — a batch the session has not taken —: nothing to write or link.
  if (!seat.batch.rows || seat.row < 0) return
  const { composer } = frame
  const still =
    composer &&
    state.composed.get(mesh) === shown &&
    state.composedCasting.get(mesh) === nodeCasting(mesh) &&
    state.composedDistance.get(mesh) === offsetSwitchesOf(mesh).maxDrawDistance
  if (!still) return writeWhole(state, frame, mesh, seat, shown)
  // Placements written meanwhile are written after every move (`writeInstanceRuns`).
  composer.link(mesh, mesh.matrixWorld.elements, NONE, false)
}

/** Marks placements `from` to `to` of `node`, an instanced mesh, written: every one at once is
 *  the mesh's whole. */
export function markInstances(state: PoseState, node: Object3D, from: number, to: number) {
  if (!isInstancedNode(node)) return
  const mesh = node as Object3D as Mesh
  if (from <= 0 && to >= node.instanceMatrix.count - 1) return void state.instances.set(mesh, null)
  let marks = state.instances.get(mesh)
  if (marks === null) return
  if (!marks) {
    marks = state.instanceMarks.get(mesh) ?? createChangedRuns()
    state.instanceMarks.set(mesh, marks)
    state.instances.set(mesh, marks)
  }
  for (let at = from; at <= to; at++) marks.mark(at)
}

/** Writes the placements marked in `mesh` alone, their matrices linked again in one call where
 *  the session composes it; all of them marked, the mesh whole. */
function writeRuns(
  state: PoseState,
  frame: PoseFrame,
  mesh: PageInstancedMesh,
  seat: Seat,
  shown: boolean,
) {
  const key = mesh as Object3D as Mesh
  const marks = state.instances.get(key)
  if (marks === undefined) return
  if (marks === null) return writeWhole(state, frame, mesh, seat, shown)
  mesh.instanceMatrix.clearUpdateRanges()
  const { count, pairs } = marks.runs()
  const links: PlacementLink[] = []
  for (let k = 0; k < count; k++) {
    const from = pairs[2 * k]!,
      to = pairs[2 * k + 1]!
    writeInstances(state, mesh, seat, shown, from, to)
    links.push(...instanceLinks(mesh, seat, from, to))
  }
  dropInstanceMarks(state, key)
  const { composer } = frame
  if (composer && state.composed.has(mesh) && links.length)
    composer.link(mesh, mesh.matrixWorld.elements, links, false)
}

/** Writes the placements marked in every instanced mesh no move wrote this frame, each shown as
 *  the mesh is; a mesh no longer seated writes none. */
export function writeInstanceRuns(state: PoseState, scene: Object3D, frame: PoseFrame) {
  for (const mesh of [...state.instances.keys()]) {
    const seat = frame.seats.get(mesh)
    if (seat?.batch.rows && seat.row >= 0 && mesh._alive && isInstancedNode(mesh))
      writeRuns(state, frame, mesh, seat, rootedUnder(mesh, scene, true))
    else dropInstanceMarks(state, mesh)
  }
}
