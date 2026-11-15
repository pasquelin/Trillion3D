import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Seat } from '../batches.ts'
import { placementIndex, placementRows, type LoadedModel } from '../models/loadedModel.ts'
import { isModelInstances, type ModelInstances } from '../models/modelInstances.ts'
import { families } from '../../host/families.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'
import type { PlacementLink } from '../../../placement/compose/gpuCompose.ts'
import { offsetSwitchesOf } from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { rootCasting } from '../models/placedRows.ts'
import {
  drawnAs,
  dropInstanceMarks,
  dropLink,
  NONE,
  touchRows,
  type PoseFrame,
  type PoseState,
  type RowFollowSend,
  type RowsOwner,
} from './poseState.ts'
import { writeSeat } from './poseSeat.ts'
import type { ModelDraws } from '../models/models.ts'
import { isInstancedNode } from '../../../scene/host/graph/kinds.ts'
import { followEverySlot, holdMoves, sendSlotMoves, type SlotMoves } from './poseSlots.ts'

/** Whether `model`, linked under the session's composition, is linked as it stands: drawn, and
 *  its rows taking of it what they took then (`rootCasting`, `maxDrawDistance`). */
const linkedAsIs = (state: PoseState, model: LoadedModel, shown: boolean) =>
  state.composed.get(model) === shown &&
  state.composedCasting.get(model) === rootCasting(model) &&
  state.composedDistance.get(model) === offsetSwitchesOf(model).maxDrawDistance

/** `model` is linked under the session's composition, drawn as `shown` says, its rows taking of
 *  it what they take now. */
function holdLinked(state: PoseState, model: LoadedModel, shown: boolean) {
  state.composed.set(model, shown)
  state.composedCasting.set(model, rootCasting(model))
  state.composedDistance.set(model, offsetSwitchesOf(model).maxDrawDistance)
}

/**
 * `model`'s rows: the model's world times each mesh's as this placement poses it, written and
 * noted for the session — or, the model only moved (`moved`) while it stands linked as it is
 * under the session's composition (`linkedAsIs`), its world sent alone, no row written. Written
 * whole, the rows are then linked to the model's world, each at its mesh's own in the placement's
 * pose (`ModelMeshSource.localOf`, `PoseComposer`): the session composes them from then on — or,
 * refused, their matrices are written as with no composer, and its next write links them. A
 * model's instances link a row per copy and mesh (`writeCopiesWhole`).
 */
export function writeModel(
  state: PoseState,
  frame: PoseFrame,
  model: LoadedModel,
  chain: boolean,
  moved: boolean,
) {
  const { models, composer } = frame,
    shown = drawnAs(state, model, chain)
  if (isModelInstances(model)) return writeCopiesWhole(state, frame, model, shown, moved)
  if (moved && composer && linkedAsIs(state, model, shown)) {
    composer.link(model, model.matrixWorld.elements, NONE, false)
    return
  }
  // The rows the model's pose writes, each linked at the mesh's own world within its graph once the
  // graph is current: a session is given no matrix (`WorldModels.pose`); without one the rows are
  // written, the pose it opens on.
  // Each placement of a record writes its own row of each source and of the world DAG's poses
  // (`WorldModels.place`).
  let accepted = false
  const draws = models.pose(
    model,
    shown,
    composer &&
      ((rowed, index) => {
        const links = rowed.rowed.map((source) => ({
          rows: source.rows,
          index,
          local: source.localOf(model),
        }))
        if (rowed.world) links.push({ rows: rowed.world.rows, index, local: IDENTITY_MATRIX4 })
        if (!links.length) return false
        accepted = composer.link(model, model.matrixWorld.elements, links, true) !== false
        return accepted
      }),
  )
  modelRowsWritten(state, model, draws)
  if (accepted) holdLinked(state, model, shown)
  else dropLink(state, model)
}

/**
 * `model`, a model's instances, moved (`moved`) while linked under the session's composition as it
 * stands — drawn, its copies taking of it what they took then (`linkedAsIs`) —: its world sent
 * alone — copies written meanwhile are written after every move (`writeInstanceRuns`) —, whatever
 * the number of copies; a switch its copies do not take (`rootCasting`) writes none of them.
 * Otherwise every copy that may be drawn is written (`writeEveryCopy`) and, where the session
 * composes, linked at its matrix times each mesh's world within the graph: the session composes
 * their matrices from then on, a move sending one. Refused (`PoseComposer.link`), they are written
 * again as with no composer, every matrix the CPU's, and its next write links them. The copies that
 * took another's instance are told with their rows (`sendCopyMoves`).
 */
function writeCopiesWhole(
  state: PoseState,
  frame: PoseFrame,
  model: ModelInstances,
  shown: boolean,
  moved: boolean,
) {
  const { models, composer } = frame
  if (moved && composer && linkedAsIs(state, model, shown))
    return void composer.link(model, model.matrixWorld.elements, NONE, false)
  // Every copy written below: the runs written since are no longer to write.
  dropInstanceMarks(state, model)
  const moves = followEverySlot(state.slots, model, shown)
  const links: PlacementLink[] | undefined = composer && []
  const draws = writeEveryCopy(state, models, model, shown, links)
  // Outside a frame's write, the frame's write tells them (`PoseState.heldMoves`).
  if (frame.follow) sendCopyMoves(frame, model, draws, moves)
  else if (draws) holdMoves(state.heldMoves, model, moves, draws)
  if (!composer || !links?.length) return void dropLink(state, model)
  if (composer.link(model, model.matrixWorld.elements, links, true) !== false)
    return holdLinked(state, model, shown)
  writeEveryCopy(state, models, model, shown)
  dropLink(state, model)
}

/** Every copy of `model` that may be drawn written (`WorldModels.copies`) and noted for the
 *  session, each linked into `links` where given — its matrices then left to the session. The draws
 *  written; none for a model never placed. */
function writeEveryCopy(
  state: PoseState,
  models: PoseFrame['models'],
  model: ModelInstances,
  shown: boolean,
  links?: PlacementLink[],
) {
  const copies = models.copies(model, shown, links)
  if (!copies) return undefined
  const last = copies.write(0, model.instanceMatrix.count - 1)
  modelRowsWritten(state, model, copies.draws, 0, last)
  return copies.draws
}

/** The frame's `follow` while `sendCopyMoves` tells the rows a copy took of its model's one cell
 *  (`send`): one record, filled by each call and emptied after it, put back at a session's close
 *  too (`frameRecord`); and the one pair it tells at a time: scratches, never made per call. */
const cellFollow = frameRecord({ send: undefined as RowFollowSend | undefined })
const cellMove = new Int32Array(2)

/** Row `row` of `owner`'s rows, of a copy's cell, holds the instance row `was` held — -1, one new
 *  to it —: told alone. */
function followCellRow(owner: RowsOwner, row: number, was: number) {
  const { send } = cellFollow
  if (!owner.rows || !send) return
  cellMove[0] = row
  cellMove[1] = was
  send(owner.rows, cellMove, 1)
}

/**
 * The moves of `model`'s last write (`poseSlots.ts`, `followSlots`), a model's instances, told to
 * the frame's `follow` in every row a copy lies at: copy `c`'s row `first + c` of each source of
 * `draws` — every variant a copy may be dressed in — and of its world DAG's poses, and each row it
 * took of its model's one cell (`eachCellRowMoved`, the copies' family). None for a model never
 * placed, or outside a frame's write.
 */
export function sendCopyMoves(
  frame: PoseFrame,
  model: ModelInstances,
  draws: ModelDraws | undefined,
  moves: SlotMoves,
) {
  const { follow } = frame
  if (!follow || !draws || !moves.count) return
  const first = placementIndex(model)
  for (let s = 0; s < draws.rowed.length; s++)
    sendSlotMoves(follow, draws.rowed[s].rows, first, moves)
  if (draws.world) sendSlotMoves(follow, draws.world.rows, first, moves)
  const copies = families.modelCopies.get()
  if (!copies) return
  cellFollow.send = follow
  try {
    for (let i = 0; i < moves.count; i++)
      copies.eachCellRowMoved(model, moves.pairs[2 * i], moves.pairs[2 * i + 1], followCellRow)
  } finally {
    cellFollow.send = undefined
  }
}

/** `model`'s rows at its rank, in each of its record's sources and the world DAG's poses, were
 *  written: noted for the session — of a model's instances, those of copies `from` to `to`, every
 *  copy by default, with the rows they took of their model's one cell (`eachCellRow`, the copies'
 *  family, fetched with that cell). */
export function modelRowsWritten(
  state: PoseState,
  model: LoadedModel,
  draws?: ModelDraws,
  from = 0,
  to = placementRows(model) - 1,
) {
  const row = placementIndex(model)
  if (to < from) return
  for (const source of draws?.rowed ?? []) touchRows(state, source, row + from, row + to)
  if (draws?.world) touchRows(state, draws.world, row + from, row + to)
  const copies = draws && families.modelCopies.get()
  copies?.eachCellRow(model, from, to, (owner, at) => touchRows(state, owner, at, at))
}

/**
 * The links of `children` when each is a seated leaf mesh, else null: each child's own local
 * matrix, whose product by the parent's world is the child's world as the transform tree composes
 * it (`refreshNode`), the same factors in the same order — the rows a child moves to linked at it
 * too (`appendMoveLinks`).
 */
function linksOf(
  children: readonly Object3D[],
  seats: ReadonlyMap<Mesh, Seat>,
  movesOf: PoseState['movesOf'],
) {
  const links: PlacementLink[] = []
  for (const child of children) {
    const seat = seats.get(child as Mesh)
    if (!seat || !seat.batch.rows || seat.row < 0 || child.children.length) return null
    // A sprite's row is no product of a world, an instanced mesh's are its placements'.
    if ((child as Mesh).primitive === 'sprite' || isInstancedNode(child)) return null
    // A leaf the session composes is not walked by the pass: its pose is brought to its local
    // matrix by this read, the one the link carries.
    void child.worldMatrix
    links.push({ rows: seat.batch.rows, index: seat.row, local: child._matrixElements })
    appendMoveLinks(links, movesOf(child as Mesh), child._matrixElements)
  }
  return links
}

/** Appends to `links` a link of each of `moves`, the rows a mesh moves to, that holds rows, at the
 *  mesh's `local`: hidden till its hand-over — its flags the CPU's —, each follows the parent's
 *  world on the GPU as the row the mesh is drawn from does. */
function appendMoveLinks(links: PlacementLink[], moves: readonly Seat[], local: ArrayLike<number>) {
  for (let k = 0; k < moves.length; k++) {
    const { batch, row } = moves[k]
    if (batch.rows && row >= 0) links.push({ rows: batch.rows, index: row, local })
  }
}

/** Links every child of `node`, drawn or not as `drawn` says, when the session composes them. One
 *  it refuses (`PoseComposer.link`) leaves them as written, the CPU's as any node's — the same
 *  product of the same factors the session would compose —, and its next move links them again. */
export function linkChildren(
  state: PoseState,
  node: Object3D,
  drawn: boolean,
  { seats, composer }: PoseFrame,
) {
  const links = node.children.length ? linksOf(node.children, seats, state.movesOf) : null
  if (!links || !composer || composer.link(node, node.matrixWorld.elements, links, true) === false)
    return
  state.composed.set(node, drawn)
  // The session composes their worlds: the transform pass walks none of them, a read refreshes.
  for (const child of node.children) child._setWorldLazy(true)
}

/** The leaves of `parent` the session no longer composes are the transform pass's again. */
export function composeEnded(parent: Object3D) {
  if (parent._alive) for (const child of parent.children) child._setWorldLazy(false)
}

/**
 * A composed parent sends its world, its children follow on the GPU — the rows they move to with
 * them —; each child that moved on its own has its rows written and sends its local matrix for
 * each (`writeSeat`, `linksOf`). False, the parent dropped, when its own
 * drawn state flipped — every child's flag follows it — or a moved child is no seated leaf any
 * more: its subtree is then written whole.
 */
export function followParent(state: PoseState, node: Object3D, drawn: boolean, frame: PoseFrame) {
  const { seats, composer } = frame
  const children = state.movedUnder.get(node) ?? NONE
  const links = state.composed.get(node) === drawn ? linksOf(children, seats, state.movesOf) : null
  if (composer && links) {
    composer.link(node, node.matrixWorld.elements, links, false)
    for (const child of children)
      writeSeat(state, child as Mesh, seats.get(child as Mesh)!, drawn && child.visible)
    return true
  }
  dropLink(state, node)
  return false
}
