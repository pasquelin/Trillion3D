import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { PlacementLink } from '../../../placement/compose/gpuCompose.ts'
import type { PlacementRows } from '../../../placement/rows/rows.ts'
import type { Seat } from '../batches.ts'
import type { ModelDraws, WorldModels } from '../models/models.ts'
import type { LoadedModel } from '../models/loadedModel.ts'
import { createChangedRuns, type ChangedRuns } from '../../../geometry/residency/ranges.ts'
import type { NodeMarks } from '../../../scene/host/world/nodeMarks.ts'
import type { SlotHistories } from './poseSlots.ts'
import type { DrawnFrom } from './drawnFrom.ts'

/** Rows a session composes on the GPU under their parent (`placement/compose/gpuCompose.ts`). */
export type PoseComposer = {
  /** The session: another one holds no link. */
  key: object
  /** The seat epoch: a seat that may have changed drops every link. */
  epoch: number
  /**
   * `parent`'s world is `world`, and rows `links` follow it, each at its local matrix — views read
   * during the call, never kept. `whole`: they are every row that follows it, any other it held is
   * the CPU's again — none at all unlinks it, its world unread —; otherwise they are children that
   * moved on their own under a parent it holds. False where the session took none — a parent's
   * first, while its composition's kernels compile (`Engine.composePlacements`) —: the rows stay
   * the world's to write, as with no composer, and the parent's next write links them again. A
   * composer that answers nothing takes them.
   */
  link(
    parent: object,
    world: ArrayLike<number>,
    links: readonly PlacementLink[],
    whole: boolean,
  ): boolean | void
}

/** No links, no world: an unlink, or a parent's world sent alone. */
export const NONE: readonly never[] = []

/** A batch's runs of rows written, `[first, last]` pairs in `pairs` (`Engine.updatePlacementRuns`). */
export type RowRunsSend = (rows: PlacementRows, pairs: ArrayLike<number>, runs: number) => void

/** Rows `moves[2i]` of `rows` hold the instance row `moves[2i + 1]` of `from` — `rows` by default
 *  — held at the last write, -1 one new to its slot, `count` pairs (`Engine.followPlacements`,
 *  `poseSlots.ts`). */
export type RowFollowSend = (
  rows: PlacementRows,
  moves: ArrayLike<number>,
  count: number,
  from?: PlacementRows,
) => void

/** A mesh handed over to its seat from the seat `from` (`../seats.ts`, `handOver`): every slot of
 *  it is told to `follow` at the row it lay at there, which the last drawn frame drew it from. */
export type Handed = { from: Seat; follow: RowFollowSend }

/** A write's moves told at the next frame's write (`PoseState.heldMoves`): `[to, from]` pairs of
 *  `holder`'s slots (`poseSlots.ts`), in the rows of the seat it holds then — an instanced mesh's
 *  — or of `draws` — a model's instances'. */
export type HeldMoves = { holder: Object3D; pairs: Int32Array; draws?: ModelDraws }

/** Whoever owns rows the world writes: a batch, or a model's mesh. */
export type RowsOwner = { readonly rows?: PlacementRows | null }

/** What a world's change list holds between two frames (`createWorldPoses`). */
export type PoseState = {
  /** The nodes whose pose or visibility moved since the last frame. */
  moved: NodeMarks
  /** The models a node of which moved, gathered by `apply`: its scratch. */
  posedModels: NodeMarks
  /** The rows written since the last frame, per batch: those rows and no other, never the span
   *  between the first and the last, which a batch of far-apart movers makes the whole table.
   *  `whole`: every row was touched at once, its one run sent, no row marked. */
  ranges: Map<RowsOwner, { rows: PlacementRows; marks: ChangedRuns; whole: boolean }>
  /** Each batch's marks, kept from frame to frame: nothing allocated for a batch that moves again. */
  marks: WeakMap<RowsOwner, ChangedRuns>
  /** Parents whose children the session composes, and whether each parent was drawn. */
  composed: Map<Object3D, boolean>
  /** Parents taken out of `composed` during an `apply`: unlinked at its end unless linked again. */
  dropped: Set<Object3D>
  /** The children of each composed parent that moved on their own, gathered by `apply`. */
  movedUnder: Map<Object3D, Object3D[]>
  /** The session that composed last (`PoseComposer.key`), held weakly: a session closed while no
   *  pose moved — a page hidden, a world at rest — is not kept, with all it holds, by the poses it
   *  once composed. */
  composedKey: WeakRef<object> | undefined
  composedEpoch: number
  /** The placements written in each instanced mesh or model's instances since the last frame —
   *  `null`: all of them —: their rows written before the next one, unless the object's whole are
   *  (`poseInstances.ts`). */
  instances: Map<Object3D, ChangedRuns | null>
  /** Each one's marks, kept from frame to frame: none made anew for an object written again. */
  instanceMarks: WeakMap<Object3D, ChangedRuns>
  /** The local each slot of an instanced mesh or a model's instances held at its last write, and
   *  the drawn ones grouped by value (`poseSlots.ts`): what tells an instance that changed slot. */
  slots: SlotHistories
  /** The moves of writes no frame's write told — an instanced mesh seated, a model's instances
   *  written, outside one —, in the order they were made: told at the next frame's write, before
   *  its own (`poseInstances.ts`, `sendHeldMoves`). */
  heldMoves: HeldMoves[]
  /** What the rows of each instanced mesh and loaded model were last written or linked from: a flag
   *  that differs writes them whole (`drawnFrom.ts`). */
  drawnFrom: WeakMap<Object3D, DrawnFrom>
  /** Where each composed parent stood as its children's rows were written, while it stands there. */
  linkedAt: WeakMap<Object3D, Float64Array>
  /** The rows each composed instanced mesh was linked at (`poseInstances.ts`, `linkStands`). */
  linkedRows: WeakMap<Object3D, readonly unknown[]>
  /** The meshes whose rows a composed parent left behind the image, till they are written. */
  stale: WeakSet<Object3D>
  /** The nodes written hidden whatever their chain: a copy the change set that brought it took
   *  others away for, until it draws (`../leaving.ts`), and a model brought, until the prologue
   *  applies its set (`../contents.ts`, `queue`). */
  held: Set<Object3D>
  /** Whether the world keeps `model` drawn out of the scene while it leaves (`../leaving.ts`):
   *  its link stands through a seating (`relink`). */
  keeps: (model: LoadedModel) => boolean
  /** The seats `mesh` moves to while it is drawn from another, hidden until its hand-over
   *  (`../seats.ts`): written with the seat it is drawn from, at its pose (`writeMoves`). */
  movesOf: (mesh: Mesh) => readonly Seat[]
}

/** Whether `node`, drawn as its chain says (`shown`), is drawn: never while held — a set read
 *  only while one is. */
export const drawnAs = (state: PoseState, node: Object3D, shown: boolean) =>
  shown && !(state.held.size && state.held.has(node))

/** What one `apply` writes the moved subtrees with: the seats, the models, the session's composer,
 *  and where the rows that took another row's instance are told (`poseSlots.ts`) — none outside a
 *  frame's write. */
export type PoseFrame = {
  seats: ReadonlyMap<Mesh, Seat>
  models: WorldModels
  composer: PoseComposer | undefined
  follow?: RowFollowSend
}

/** Rows `from`..`to` of a batch were written: marked, each run sent before the next frame. */
export function touchRows(state: PoseState, owner: RowsOwner, from: number, to: number) {
  if (!owner.rows) return
  let range = state.ranges.get(owner)
  if (!range || range.rows !== owner.rows) {
    let marks = state.marks.get(owner)
    if (!marks) state.marks.set(owner, (marks = createChangedRuns()))
    // Marks left unsent by the last range, or sent: `settle`, the rows replaced, a frame's send.
    marks.clear()
    state.ranges.set(owner, (range = { rows: owner.rows, marks, whole: false }))
  }
  if (from === 0 && to === owner.rows.capacity - 1) range.whole = true
  else if (!range.whole) for (let row = from; row <= to; row++) range.marks.mark(row)
}

/** `node` is composed by the session no more: dropped, unlinked at the frame's end unless linked
 *  again (`sendRanges`). Whether it was. */
export function dropLink(state: PoseState, node: Object3D) {
  if (!state.composed.delete(node)) return false
  state.dropped.add(node)
  return true
}

/** The placements marked in `node` are written, or no longer to write: its marks cleared for the
 *  next write. */
export function dropInstanceMarks(state: PoseState, node: Object3D) {
  state.instances.get(node)?.clear()
  state.instances.delete(node)
}
