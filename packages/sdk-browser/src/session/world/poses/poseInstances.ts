import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Seat } from '../batches.ts'
import type { PageInstancedMesh } from '../../../geometry/pages/pageMesh.ts'
import type { PlacementLink } from '../../../placement/compose/gpuCompose.ts'
import { createChangedRuns } from '../../../geometry/residency/ranges.ts'
import { isInstancedNode } from '../../../scene/host/graph/kinds.ts'
import { shownUnder } from '../../../scene/host/world/rooted.ts'
import { drawnFlags, noteDrawn, noteRuns, noteSent } from './drawnFrom.ts'
import {
  drawnAs,
  dropInstanceMarks,
  dropLink,
  NONE,
  type PoseFrame,
  type PoseState,
} from './poseState.ts'
import { writeInstances, writeMoves } from './poseSeat.ts'
import { isModelInstances, type ModelInstances } from '../models/modelInstances.ts'
import { modelRowsWritten, sendCopyMoves, writeModel } from './poseLinks.ts'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'
import { followEverySlot, followSlots, sendSlotMoves, type SlotMoves } from './poseSlots.ts'

/**
 * AN INSTANCED MESH'S ROWS, COMPOSED UNDER ITS OWN WORLD.
 *
 * Its rows are its placements, each its world times the placement's matrix (`writeInstances`).
 * Written whole, they are linked to its world, each at its placement's matrix, as a model's rows
 * are to the model's (`PoseComposer`): from then on a move sends its world alone, whatever the
 * number of placements. Placements written are written again alone, their new matrices linked; a
 * flip of what every row carries — drawn or not, how it casts — writes them whole. The rows it moves
 * to while it is drawn from another are written and linked with them, hidden (`appendLinks`): a
 * move sends its world alone for them all. Without a composer, every write is the CPU's. Each write
 * tells the session the rows whose placement took the instance another one held (`poseSlots.ts`,
 * `sendMeshMoves`): the motion follows the instance, not its row.
 */

/** The moves of `mesh`'s last write (`followSlots`) told to the frame's `follow`, in the rows of
 *  `seat` and of each seat it moves to (`PoseState.movesOf`): the rows its slots lie at. */
function sendMeshMoves(
  state: PoseState,
  frame: PoseFrame,
  mesh: PageInstancedMesh,
  seat: Seat,
  moves: SlotMoves,
) {
  const { follow } = frame
  if (!follow || !moves.count) return
  if (seat.batch.rows && seat.row >= 0) sendSlotMoves(follow, seat.batch.rows, seat.row, moves)
  const others = state.movesOf(mesh as Object3D as Mesh)
  for (let k = 0; k < others.length; k++) {
    const { batch, row } = others[k]
    if (batch.rows && row >= 0) sendSlotMoves(follow, batch.rows, row, moves)
  }
}

/** The moves of the writes no frame's write told since the last one (`PoseState.heldMoves`), told
 *  now in the order they were made, before this frame's own, which follow them: an instanced
 *  mesh's in the rows of the seat it holds now — a mesh handed over to another seat meanwhile, in
 *  that seat's, which followed it hidden —, a model's instances' in the draws written then. */
export function sendHeldMoves(state: PoseState, frame: PoseFrame) {
  for (const { holder, pairs, draws } of state.heldMoves) {
    const moves = { pairs, count: pairs.length / 2 }
    const seat = draws ? undefined : frame.seats.get(holder as Mesh)
    if (draws) sendCopyMoves(frame, holder as ModelInstances, draws, moves)
    else if (seat) sendMeshMoves(state, frame, holder as PageInstancedMesh, seat, moves)
  }
  state.heldMoves.length = 0
}

/** Where the rows of `mesh` at `seat`, and at each seat it moves to, begin, and how many placements it has: what its links name. */
const rowsLinked = (state: PoseState, mesh: PageInstancedMesh, seat: Seat) => [
  mesh.instanceMatrix.count,
  ...[seat, ...state.movesOf(mesh as Object3D as Mesh)].flatMap(({ batch, row }) => [
    batch.rows,
    row,
  ]),
]

/** Whether the links the session holds for `mesh` still name its rows: a seat taken or let go elsewhere moved none of them. */
export function linkStands(
  state: PoseState,
  mesh: PageInstancedMesh,
  seats: ReadonlyMap<Mesh, Seat>,
) {
  const linked = state.linkedRows.get(mesh),
    seat = seats.get(mesh as Object3D as Mesh)
  if (!linked || !seat || !mesh._alive) return false
  const now = rowsLinked(state, mesh, seat)
  return now.length === linked.length && now.every((at, k) => at === linked[k])
}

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

/** Appends to `links` those of placements `from` to `to` of `seat` and of each row `mesh` moves to
 *  that it holds (`PoseState.movesOf`): those follow its world under its composition as the rows it
 *  is drawn from do, hidden — their flags the CPU's —, till its hand-over. Returns `links`. */
function appendLinks(
  state: PoseState,
  links: PlacementLink[],
  mesh: PageInstancedMesh,
  seat: Seat,
  from: number,
  to: number,
) {
  appendAll(links, instanceLinks(mesh, seat, from, to))
  const moves = state.movesOf(mesh as Object3D as Mesh)
  for (let k = 0; k < moves.length; k++)
    if (moves[k].batch.rows && moves[k].row >= 0)
      appendAll(links, instanceLinks(mesh, moves[k], from, to))
  return links
}

/** Writes `mesh`'s rows whole — those it moves to with them, hidden (`writeMoves`) — and links them
 *  all under its world, when the session composes (`appendLinks`). The CPU writes every matrix
 *  still: the placement tree orders the placements by them and boxes them first
 *  (`placementTree.ts`) — and a link the session refuses (`PoseComposer.link`) leaves them as
 *  written, its next write linking them. The update ranges a hand write named after its
 *  `needsUpdate` are spent with it. */
function writeWhole(
  state: PoseState,
  frame: PoseFrame,
  mesh: PageInstancedMesh,
  seat: Seat,
  shown: boolean,
) {
  const last = mesh.instanceMatrix.count - 1
  const key = mesh as Object3D as Mesh
  dropInstanceMarks(state, key)
  mesh.instanceMatrix.clearUpdateRanges()
  sendMeshMoves(state, frame, mesh, seat, followEverySlot(state.slots, mesh, shown))
  writeInstances(state, mesh, seat, shown, 0, last)
  writeMoves(state, key)
  noteDrawn(state, mesh, shown)
  const { composer } = frame,
    world = mesh.matrixWorld.elements
  if (
    !composer ||
    last < 0 ||
    composer.link(mesh, world, appendLinks(state, [], mesh, seat, 0, last), true) === false
  ) {
    dropLink(state, mesh)
    return
  }
  state.composed.set(mesh, shown)
  state.linkedRows.set(mesh, rowsLinked(state, mesh, seat))
}

/**
 * A moved instanced mesh, drawn as its chain says unless held (`drawnAs`): linked under the
 * session's composition, drawn, casting and drawn within a distance as it was, its world sent
 * alone, no row written — the rows it moves to follow it under that composition with those it is
 * drawn from (`appendLinks`) —; otherwise written whole (`writeWhole`).
 */
export function writeInstanced(
  state: PoseState,
  frame: PoseFrame,
  mesh: PageInstancedMesh,
  seat: Seat,
  chain: boolean,
) {
  // Rows not held yet — a batch the session has not taken —: nothing to write or link.
  if (!seat.batch.rows || seat.row < 0) return
  const shown = drawnAs(state, mesh as Object3D, chain)
  const { composer } = frame
  if (!composer || state.composed.get(mesh) !== shown || !drawnFlags(state, mesh, shown))
    return writeWhole(state, frame, mesh, seat, shown)
  // Placements written meanwhile are written after every move (`writeInstanceRuns`).
  composer.link(mesh, mesh.matrixWorld.elements, NONE, false)
  noteSent(state, mesh)
}

/** Marks placements `from` to `to` of `node`, an instanced mesh or a model's instances, written:
 *  every one at once is the object's whole. */
export function markInstances(state: PoseState, node: Object3D, from: number, to: number) {
  if (!isInstancedNode(node) && !isModelInstances(node)) return
  if (from <= 0 && to >= node.instanceMatrix.count - 1) return void state.instances.set(node, null)
  let marks = state.instances.get(node)
  if (marks === null) return
  if (!marks) {
    marks = state.instanceMarks.get(node) ?? createChangedRuns()
    state.instanceMarks.set(node, marks)
    state.instances.set(node, marks)
  }
  for (let at = from; at <= to; at++) marks.mark(at)
}

/** Writes the copies marked in `model`, a model's instances, alone — all of them marked, its rows
 *  whole (`writeModel`) —, shown as it is, by one writer whatever their runs; linked again at
 *  their new locals in one call where the session composes it; none while its world has not
 *  placed it. The copies that took another's instance are told with their rows
 *  (`sendCopyMoves`). */
function writeCopies(state: PoseState, frame: PoseFrame, model: ModelInstances, shown: boolean) {
  const marks = state.instances.get(model)
  if (marks === undefined) return
  if (marks === null) return writeModel(state, frame, model, shown, false)
  const { composer } = frame
  const links: PlacementLink[] | undefined = composer && state.composed.has(model) ? [] : undefined
  const copies = frame.models.copies(model, shown, links)
  const { count, pairs } = marks.runs()
  const moves = followSlots(state.slots, model, shown, pairs, count)
  sendCopyMoves(frame, model, copies?.draws, moves)
  for (let k = 0; copies && k < count; k++) {
    const from = pairs[2 * k]!
    modelRowsWritten(state, model, copies.draws, from, copies.write(from, pairs[2 * k + 1]!))
  }
  noteRuns(state, model)
  dropInstanceMarks(state, model)
  if (links?.length) composer!.link(model, model.matrixWorld.elements, links, false)
}

/** Writes the placements marked in `mesh` alone — into the rows it moves to too, hidden
 *  (`writeMoves`) —, their matrices linked again in one call where the session composes it, those
 *  rows' with them (`appendLinks`); all of them marked, the mesh whole. The placements that took
 *  another's instance are told with their rows (`sendMeshMoves`). */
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
  sendMeshMoves(state, frame, mesh, seat, followSlots(state.slots, mesh, shown, pairs, count))
  const links: PlacementLink[] = []
  for (let k = 0; k < count; k++) {
    const from = pairs[2 * k]!,
      to = pairs[2 * k + 1]!
    writeInstances(state, mesh, seat, shown, from, to)
    writeMoves(state, key, from, to)
    appendLinks(state, links, mesh, seat, from, to)
  }
  noteRuns(state, mesh)
  dropInstanceMarks(state, key)
  const { composer } = frame
  if (composer && state.composed.has(mesh) && links.length)
    composer.link(mesh, mesh.matrixWorld.elements, links, false)
}

/** Writes the placements marked in every instanced mesh or model's instances no move wrote this
 *  frame, each shown as the object is; a mesh no longer seated, a model's instances destroyed, and
 *  an object out of the scene — its world lets it go (`../leaving.ts`) — write none. */
export function writeInstanceRuns(state: PoseState, scene: Object3D, frame: PoseFrame) {
  for (const mesh of [...state.instances.keys()]) {
    const chain = mesh._alive ? shownUnder(mesh, scene) : undefined
    const seat = frame.seats.get(mesh as Mesh)
    if (chain === undefined) dropInstanceMarks(state, mesh)
    else if (isModelInstances(mesh)) writeCopies(state, frame, mesh, drawnAs(state, mesh, chain))
    else if (seat?.batch.rows && seat.row >= 0 && isInstancedNode(mesh))
      writeRuns(state, frame, mesh, seat, drawnAs(state, mesh, chain))
    else dropInstanceMarks(state, mesh)
  }
}
