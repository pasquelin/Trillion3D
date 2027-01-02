import { sameElements } from '../../../../../math/src/matrix/matrixElements.ts'
import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { updateTransformTree } from '../../../../../sdk-core/src/world/transform/pass.ts'
import type { Batch, Seat } from '../batches.ts'
import type { LoadedModel } from '../models/loadedModel.ts'
import type { WorldModels } from '../models/models.ts'
import { chainShown, rootedUnder, shownUnder } from '../../../scene/host/world/rooted.ts'
import { NodeMarks } from '../../../scene/host/world/nodeMarks.ts'
import { writeModelNode } from '../models/modelNodes.ts'
import { modelAbove } from '../models/nodeRows.ts'
import { isLoadedModel } from '../../../../../sdk-core/src/world/object/instances.ts'
import {
  dropInstanceMarks,
  dropLink,
  NONE,
  touchRows,
  type Handed,
  type PoseComposer,
  type PoseFrame,
  type PoseState,
  type RowFollowSend,
  type RowRunsSend,
  type RowsOwner,
} from './poseState.ts'
import { writeHidden, writeSeat } from './poseSeat.ts'
import { pieceWritten, placementsWritten, standsToDrawn } from './drawnFrom.ts'
import {
  linkStands,
  markInstances,
  sendHeldMoves,
  writeInstanced,
  writeInstanceRuns,
} from './poseInstances.ts'
import { isInstancedNode } from '../../../scene/host/graph/kinds.ts'
import {
  composeEnded,
  followParent,
  linkChildren,
  modelRowsWritten,
  writeModel,
} from './poseLinks.ts'

/** The seats of a write outside a frame's walk: none read. */
const NO_SEATS: ReadonlyMap<Mesh, Seat> = new Map()

/** Whether `node` is a loaded model (`isLoadedModel`). */
const isModel: (node: Object3D) => node is LoadedModel = isLoadedModel

/** The copies a world holds hidden, the models it keeps drawn as they leave and the seats each mesh
 *  moves to (`PoseState`). */
type Holds = Partial<Pick<PoseState, 'held' | 'keeps' | 'movesOf'>>

/** The seats of a mesh that moves to none. */
const NO_MOVES: readonly Seat[] = []

/** A change list with nothing moved, written or linked, holding hidden `held`, keeping drawn what
 *  `keeps` names and writing each mesh's rows into the seats `movesOf` names. */
const newPoseState = (
  held: Set<Object3D>,
  keeps: PoseState['keeps'],
  movesOf: PoseState['movesOf'],
): PoseState => ({
  moved: new NodeMarks(),
  posedModels: new NodeMarks(),
  ranges: new Map(),
  marks: new WeakMap(),
  composed: new Map(),
  dropped: new Set(),
  movedUnder: new Map(),
  composedKey: undefined,
  composedEpoch: -1,
  instances: new Map(),
  instanceMarks: new WeakMap(),
  slots: new WeakMap(),
  heldMoves: [],
  held,
  keeps,
  drawnFrom: new WeakMap(),
  linkedAt: new WeakMap(),
  linkedRows: new WeakMap(),
  stale: new WeakSet(),
  movesOf,
})

/** A node whose rows the session composes under its own world, whose children it never composes:
 *  a loaded model (`writeModel`), an instanced mesh (`writeInstanced`). */
const composesOwn = (node: Object3D) => isModel(node) || isInstancedNode(node)

/**
 * The per-frame change list of a world: the nodes whose pose or visibility moved since the last
 * frame, and the rows those writes touched. `apply` runs once before a frame: the transform tree's
 * frame pass brings every changed world matrix up to date (`pass.ts`), each node once, then the
 * moved nodes have their subtrees' rows and their models' written — a node under another moved node is
 * written with it, never twice (`chainShown`) —, and each run of rows written in each instance
 * buffer is handed to the session, the rows between never named. A frame with nothing moved does
 * nothing.
 *
 * A parent whose children are all seated leaf meshes may have them composed by the session on the
 * GPU (`PoseComposer`): it then sends its world instead of writing their matrices. Their flags are
 * still written into their rows, by the one write any row takes (`writeSeat`): a child that moved
 * on its own — its pose, its visibility, its casting — is written as any seat is, and the session
 * parks, takes or marks it from that write as it does every row.
 * `held`: the copies written hidden whatever their chain (`PoseState.held`), which the world's
 * contents hold and let go of (`../leaving.ts`); `keeps`, the models it keeps drawn as they leave;
 * `movesOf`, the seats each mesh moves to while it is drawn from another (`../seats.ts`), which
 * every write of it writes too, hidden, and a composition links with the rows it is drawn from: the
 * camera's cut walks them where it stands, and the poses the last image drew follow them, so its
 * first image on one moves it a frame's way.
 */
export function createWorldPoses({
  held = new Set(),
  keeps = () => false,
  movesOf = () => NO_MOVES,
}: Holds = {}) {
  const state = newPoseState(held, keeps, movesOf)
  const touchRange = (owner: RowsOwner, from: number, to: number) =>
    touchRows(state, owner, from, to)
  return joined({
    touch: (batch: Batch, row: number) => touchRange(batch, row, row),
    ...modelWrites(state),
    touchRange,
    /** `mesh` written into the rows of `seat` it is drawn from — `handed` over from others, its
     *  instances followed there (`poseSeat.ts`) —, and into those it moves to. */
    writeSeat: (mesh: Mesh, seat: Seat, shown: boolean, handed?: Handed) =>
      writeSeat(state, mesh, seat, shown, handed),
    /** `seat`, a row `mesh` moves to, written at its pose, hidden, the placements written since the
     *  last frame left to the row it is drawn from (`poseSeat.ts`). */
    writeHidden: (mesh: Mesh, seat: Seat) => writeHidden(state, mesh, seat),
    /** A node's pose, visibility or `castShadow` moved: it and its subtree are written before the
     *  next frame. */
    moved(node: Object3D) {
      state.moved.add(node)
    },
    /** Placements `from` to `to` of an instanced mesh were written: their rows are before the next
     *  frame, each once, whatever order they were written in (`poseInstances.ts`). */
    instances: (node: Object3D, from: number, to: number) => markInstances(state, node, from, to),
    /** `parent`'s children changed: written whole at the next frame (`restructure`). */
    structure: (parent: Object3D) => restructure(state, parent),
    ...comparisons(state),
    get pending() {
      return state.moved.count > 0 || state.ranges.size > 0 || state.instances.size > 0
    },
    /** Writes what moved, then hands each batch's runs of rows written to `send`; the rows that
     *  took the instance another row held, told to `follow` as they are written (`poseSlots.ts`). */
    apply(
      scene: Object3D,
      seats: ReadonlyMap<Mesh, Seat>,
      models: WorldModels,
      send: RowRunsSend,
      composer?: PoseComposer,
      follow?: RowFollowSend,
    ) {
      relink(state, scene, composer, seats)
      const frame: PoseFrame = { seats, models, composer, follow }
      sendHeldMoves(state, frame)
      if (state.moved.count) writeMoved(state, scene, frame)
      writeInstanceRuns(state, scene, frame)
      sendRanges(state, send, composer)
    },
    /** A session about to open reads every row as written (`settleRows`). */
    settle: () => settleRows(state),
  })
}

/** What a node back in the scene is compared with (`../returns.ts`, `drawnFrom.ts`). */
function comparisons(state: PoseState) {
  return {
    standsToDrawn: (node: Object3D, seat: Seat | undefined, chain: boolean) =>
      standsToDrawn(state, node, seat, chain),
    placementsWritten: (node: Object3D) => placementsWritten(state, node),
    pieceWritten: (model: Object3D, back?: Object3D) => pieceWritten(state, model, back),
    /** `node` is back, `before` its children at the last take: composed over others, or its
     *  world no more the one they were linked at, it is written whole and linked again. */
    regrouped(node: Object3D, before: readonly Object3D[] | undefined) {
      if (composesOwn(node) || !state.composed.has(node)) return
      const at = state.linkedAt.get(node)
      node.updateWorldMatrix(true, false)
      if (before === node.children && at && sameElements(at, node.matrixWorld.elements)) return
      restructure(state, node)
    },
  }
}

/** The writes of a world's models outside a frame's walk (`createWorldPoses`). */
function modelWrites(state: PoseState) {
  return {
    /** Every row of `model`'s meshes written from the model as it stands, outside a frame's walk
     *  (`writeModel` with no composer): the CPU's, whole; a link the session holds for them is let
     *  go at the next walk and made again. */
    writeModel(models: WorldModels, model: LoadedModel, shown: boolean) {
      writeModel(state, { seats: NO_SEATS, models, composer: undefined }, model, shown, false)
      state.moved.add(model)
    },
    /** `model` destroyed: its rows hidden unread (`WorldModels.unplace`), sent before the next
     *  frame; a link the session holds for them let go. */
    forgetModel(models: WorldModels, model: LoadedModel) {
      modelRowsWritten(state, model, models.unplace(model))
      dropLink(state, model)
    },
  }
}

/** `parent`'s children changed: a parent the session composes may no longer hold leaf meshes
 *  alone, and the children it gained or lost have rows nobody writes while it follows its link. It
 *  is dropped and written whole at the next frame, linked again if it still may be. */
function restructure(state: PoseState, parent: Object3D) {
  if (!state.composed.delete(parent)) return
  state.dropped.add(parent)
  state.moved.add(parent)
}

/** A session about to open reads every row as written: no row is left to send it, and no move
 *  either — it draws every placement first at the pose it opens on. */
function settleRows(state: PoseState) {
  state.ranges.clear()
  for (const mesh of [...state.instances.keys()]) dropInstanceMarks(state, mesh)
  state.heldMoves.length = 0
}

/** Writes the rows of `node`'s subtree. A composed parent sends its world instead
 *  (`followParent`); one dropped is written whole and linked again, as `link` asks of `node`. */
function writeSubtree(
  state: PoseState,
  node: Object3D,
  shown: boolean,
  frame: PoseFrame,
  link: boolean,
) {
  const drawn = shown && node.visible
  const seat = frame.seats.get(node as Mesh)
  if (seat && isInstancedNode(node)) writeInstanced(state, frame, node, seat, drawn)
  else if (seat) writeSeat(state, node as Mesh, seat, drawn)
  // A model's rows are linked under the model itself (`writeModel`), an instanced mesh's under
  // its own world (`writeInstanced`); their children are written as any node's, no composition of
  // theirs beside it.
  const own = composesOwn(node)
  if (isModel(node)) writeModel(state, frame, node, drawn, true)
  const linked = !own && state.composed.has(node)
  if (linked && followParent(state, node, drawn, frame)) return
  const { children } = node
  for (let k = 0; k < children.length; k++) writeSubtree(state, children[k], drawn, frame, false)
  if (!own && frame.composer && (link || linked)) linkChildren(state, node, drawn, frame)
}

/** Writes back the rows the link of `node`, let go out of the scene, held, and its own, where the page
 *  put them last: an instanced mesh's, any other's leaves'. No model's, parked by then or kept as they
 *  stood, nor what else hangs below: each parent let go is written on its own. */
function writeLeft(state: PoseState, frame: PoseFrame, node: Object3D) {
  const { seats } = frame,
    drawn = rootedUnder(node, null, true),
    seat = seats.get(node as Mesh)
  if (isInstancedNode(node)) return void (seat && writeInstanced(state, frame, node, seat, drawn))
  if (seat) writeSeat(state, node as Mesh, seat, drawn)
  for (const child of node.children) {
    const at = seats.get(child as Mesh)
    if (at) writeSeat(state, child as Mesh, at, drawn && child.visible)
  }
}

/** Another session or another seating holds none of the links: the composed parents' rows are
 *  written whole again, and linked anew where they still may be. A model the world keeps drawn as
 *  it leaves — out of the scene, or destroyed, never read again (`PoseState.keeps`) — keeps its
 *  link while the same session draws it: its rows are its placement's, which no seating moves, and
 *  its world lets it go — parks it once what replaced it draws (`../leaving.ts`) —, never a write
 *  of the scene's. */
function relink(
  state: PoseState,
  scene: Object3D,
  composer: PoseComposer | undefined,
  seats: ReadonlyMap<Mesh, Seat>,
) {
  const { composed } = state
  // No composer is no session: the key of one collected reads `undefined` as no composer does,
  // and names none.
  const sameSession = !!composer && composer.key === state.composedKey?.deref()
  if (composed.size && (!sameSession || composer?.epoch !== state.composedEpoch)) {
    for (const parent of composed.keys()) {
      if (sameSession && isModel(parent) && state.keeps(parent)) continue
      // An instanced mesh of the scene whose rows are those it was linked at: another's seat moved. One out of it is let go.
      if (
        sameSession &&
        isInstancedNode(parent) &&
        linkStands(state, parent, seats) &&
        rootedUnder(parent, scene)
      )
        continue
      restructure(state, parent)
      if (!composesOwn(parent)) composeEnded(parent)
    }
  }
  if (!sameSession) state.composedKey = composer && new WeakRef(composer.key)
  state.composedEpoch = composer?.epoch ?? -1
}

/** Writes every moved node's subtree, once, after the transform tree's frame pass. */
function writeMoved(state: PoseState, scene: Object3D, frame: PoseFrame) {
  const { moved, movedUnder, composed } = state
  updateTransformTree(Object3D._treeOf(scene))
  // A child of a composed parent is written through it: the parent sends its world, the
  // child's row and link follow (`followParent`).
  for (let k = 0; k < moved.count; k++) {
    const node = moved.list[k]!
    const parent = node._alive ? node.parent : null
    // A model's rows are linked under it, its children's moves are no parent's (`writeModel`).
    if (!parent || !composed.has(parent) || composesOwn(parent)) continue
    const children = movedUnder.get(parent)
    if (children) children.push(node)
    else movedUnder.set(parent, [node])
  }
  for (const parent of movedUnder.keys()) moved.add(parent)
  writeMovedNodes(state, scene, frame)
  moved.clear()
  movedUnder.clear()
}

/** Each moved node's subtree, then each model one of them is a node of. */
function writeMovedNodes(state: PoseState, scene: Object3D, frame: PoseFrame) {
  const { moved, posedModels: posed } = state
  // Empty even after a write that threw.
  posed.clear()
  for (let k = 0; k < moved.count; k++) {
    const node = moved.list[k]!
    if (!node._alive) continue
    // A node of a loaded model poses its placement (`placementPose.ts`), never the graph its
    // placements share: its subtree follows at the placement's next read.
    writeModelNode(node)
    // A node of a model, not a model itself: the nearest model above it.
    const model = isModel(node) ? undefined : modelAbove(node)
    if (model) posed.add(model)
    // A node out of the scene keeps the rows it left with till its world lets it go
    // (`../leaving.ts`), but for a parent whose link was dropped meanwhile: written back whatever
    // moved above it, no parent out of the scene writing its subtree.
    if (state.dropped.has(node) && !rootedUnder(node, scene)) {
      writeLeft(state, frame, node)
      continue
    }
    const shown = chainShown(node, scene, moved)
    if (shown != null) writeSubtree(state, node, shown, frame, node !== scene)
  }
  // A model whose node moved is posed once, its rows reading the node's write in its pose.
  for (let k = 0; k < posed.count; k++) {
    const model = posed.list[k] as LoadedModel,
      chain = shownUnder(model, scene)
    if (chain !== undefined) writeModel(state, frame, model, chain, false)
  }
  posed.clear()
}

/** Unlinks every parent dropped and not linked again, then hands each batch's runs of rows
 *  written to `send`. */
function sendRanges(state: PoseState, send: RowRunsSend, composer: PoseComposer | undefined) {
  // A parent dropped and not linked again: every row it held is the CPU's, written above. The
  // unlink reads no world: a parent destroyed since it was linked is unlinked all the same.
  for (const parent of state.dropped)
    if (!state.composed.has(parent)) {
      composer?.link(parent, NONE, NONE, true)
      if (!composesOwn(parent)) composeEnded(parent)
    }
  state.dropped.clear()
  for (const [batch, range] of state.ranges) {
    if (batch.rows !== range.rows) continue
    if (range.whole) {
      send(range.rows, [0, range.rows.capacity - 1], 1)
      continue
    }
    const { count, pairs } = range.marks.runs()
    send(range.rows, pairs, count)
  }
  state.ranges.clear()
}
