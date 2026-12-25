/**
 * WHAT A NODE IS DRAWN FROM, compared with the node as it stands now (#1787): a node back in the
 * scene is written again only where the two differ (`../returns.ts`). A mesh's row says it itself:
 * the pose, whether it is shown, how it casts and from how far. A loaded model and an instanced mesh
 * hold many rows, whose matrices may be the session's alone (`PoseComposer`): what they were last
 * written or linked from is kept, one record each (`DrawnFrom`).
 *
 * The rows under a parent the session composes stand where the parent stood as it was linked
 * (`linkedAt`): the first world sent alone that differs leaves them behind the image, and marks each
 * (`stale`), once a link. Such a row counts as different, whatever parent its mesh hangs from by then.
 */
import { sameElements } from '../../../../../math/src/matrix/matrixElements.ts'
import { MATRIX_VALUES } from '../../../../../math/src/batch/strides.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { isLoadedModel } from '../../../../../sdk-core/src/world/object/instances.ts'
import { offsetSwitchesOf } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import {
  contentsWrittenSince,
  contentWrites,
  nodesWrittenSince,
  nodeWrites,
} from '../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import { placementWorld, rowDrawDistance } from '../../../placement/rows/rows.ts'
import { nodeCasting } from '../../../visibility/shader/castingMark.ts'
import type { Seat } from '../batches.ts'
import { placedNodes, type LoadedModel } from '../models/loadedModel.ts'
import { modelAbove } from '../models/nodeRows.ts'
import { rootCasting } from '../models/placedRows.ts'
import { rowMatrix } from './rowMatrix.ts'
import { drawnAs, type PoseState } from './poseState.ts'

/** What the rows of a model or an instanced mesh were last written or linked from: its world, how
 *  it was drawn, and the writes counted then, of nodes and of contents. */
export type DrawnFrom = {
  readonly world: Float64Array
  shown: boolean
  casting: number
  distance: number
  nodes: number
  contents: number
  /** The built node found written since, told once until the next image writes it. */
  told?: Object3D
}

/** How a node back in the scene stands to what it is drawn from: as drawn; at the pose drawn, its
 *  flags written since; or elsewhere. */
export type Stands = 'drawn' | 'posed' | 'moved'

const isModel: (node: Object3D) => node is LoadedModel = isLoadedModel

/** How the rows of `node` cast, as far as it alone says it. */
const castingOf = (node: Object3D) => (isModel(node) ? rootCasting(node) : nodeCasting(node))

/** The rows of `node`, a model or an instanced mesh, are written whole from it as it stands. */
export function noteDrawn(state: PoseState, node: Object3D, shown: boolean) {
  let from = state.drawnFrom.get(node)
  if (!from) {
    from = {
      ...{ world: new Float64Array(MATRIX_VALUES), shown, casting: 0, distance: 0 },
      ...{ nodes: 0, contents: 0 },
    }
    state.drawnFrom.set(node, from)
  }
  from.world.set(node.matrixWorld.elements)
  from.shown = shown
  from.casting = castingOf(node)
  from.distance = offsetSwitchesOf(node).maxDrawDistance
  from.nodes = nodeWrites()
  from.contents = contentWrites()
}

/** The placements of `node` written since are in its rows, those alone. */
export function noteRuns(state: PoseState, node: Object3D) {
  const from = state.drawnFrom.get(node)
  if (from) from.contents = contentWrites()
}

/** The world of `node` was sent alone, its rows left as they were. */
export const noteSent = (state: PoseState, node: Object3D) =>
  void state.drawnFrom.get(node)?.world.set(node.matrixWorld.elements)

/** Whether the rows of `node` took of it what they would take now, its pose apart. */
export function drawnFlags(state: PoseState, node: Object3D, shown: boolean) {
  const from = state.drawnFrom.get(node)
  return (
    from?.shown === shown &&
    from.casting === castingOf(node) &&
    from.distance === offsetSwitchesOf(node).maxDrawDistance
  )
}

/** The children of `parent`, their rows just written, are composed under it from now on. */
export function noteLinked(state: PoseState, parent: Object3D) {
  state.linkedAt.set(parent, Float64Array.from(parent.matrixWorld.elements))
  for (const child of parent.children) state.stale.delete(child)
}

/** The world of `parent` is sent alone: the rows of its children stay where they were written.
 *  O(1) but for the first world that differs since the link, O(children). */
export function noteFollowed(state: PoseState, parent: Object3D) {
  const at = state.linkedAt.get(parent)
  if (!at || sameElements(at, parent.matrixWorld.elements)) return
  state.linkedAt.delete(parent)
  for (const child of parent.children) state.stale.add(child)
}

/** How `node`, its world brought up to date, stands to what it is drawn from: the row of `seat` for
 *  a mesh, the record of a model or an instanced mesh, which has no `seat` here. A row left behind
 *  by its parent is said so once: the caller has it written. */
export function standsToDrawn(
  state: PoseState,
  node: Object3D,
  seat: Seat | undefined,
  chain: boolean,
): Stands {
  node.updateWorldMatrix(true, false)
  const shown = drawnAs(state, node, chain)
  if (!seat) {
    const from = state.drawnFrom.get(node)
    if (!from || !sameElements(from.world, node.matrixWorld.elements)) return 'moved'
    return drawnFlags(state, node, shown) ? 'drawn' : 'posed'
  }
  const { rows } = seat.batch,
    { row } = seat
  if (state.stale.delete(node) || !rows || row < 0) return 'moved'
  if (!sameElements(placementWorld(rows, row).elements, rowMatrix(node as Mesh))) return 'moved'
  const same =
    rows.live[row] === (shown ? 1 : 0) &&
    rows.casting[row] === nodeCasting(node) &&
    (rowDrawDistance({ rows, index: row })?.max ?? 0) ===
      Math.fround(offsetSwitchesOf(node).maxDrawDistance)
  return same ? 'drawn' : 'posed'
}

/** A node `node`, a model, built that was shown, hidden or given other flags since the model's rows
 *  were written, or may have been: written as one written in the scene, it has them written again.
 *  The writes noted since are read for a model that built one alone, and no more once `back`, a node
 *  of it the caller marks moved, was told of one — while it still hangs under the model. Each node
 *  back after it is told too: the first may leave again. */
export function pieceWritten(state: PoseState, node: Object3D, back?: Object3D) {
  const from = state.drawnFrom.get(node),
    built = isModel(node) ? placedNodes(node) : undefined
  if (!from || !built?.size || from.nodes === nodeWrites()) return undefined
  if (from.told && state.moved.has(from.told) && modelAbove(from.told) === node)
    return back && from.told
  const bySlot = new Map(Array.from(built.values(), (piece) => [piece.index, piece]))
  let written: Object3D | undefined
  const whole = nodesWrittenSince(from.nodes, (slot) => void (written ??= bySlot.get(slot)))
  if (!whole) written ??= bySlot.values().next().value
  if (!written) from.nodes = nodeWrites()
  if (written) from.told = back
  return written
}

/** Whether a placement of `node` was written since its rows were, or may have been. */
export function placementsWritten(state: PoseState, node: Object3D) {
  const from = state.drawnFrom.get(node)
  if (!from) return true
  let written = false
  const whole = contentsWrittenSince(
    from.contents,
    (slot) => void (written ||= slot === node.index),
  )
  if (!written && whole) from.contents = contentWrites()
  return written || !whole
}
