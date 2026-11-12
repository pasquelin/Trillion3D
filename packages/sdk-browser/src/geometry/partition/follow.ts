/**
 * How a partitioned scene gives its cells' nodes their rows (`cells.ts`): each at the world matrix
 * the engine composes for a child of its core parent, shown, and casting as its host mesh says
 * (`castShadow`) — a light cut leaves a shadowless row out. The session composes them
 * (`Engine.composePlacements`): every core parent of the scene is one parent of the composition,
 * its world — its own in the scene's frame, times the frame's, the model's world, when a world
 * draws the scene — sent alone, the rows linked to it each at its node's own matrix.
 * Each frame sends each parent its world as it stands, and the composition alone decides whether
 * it moved (`placement/compose/gpuComposeSlot.ts`): one matrix a parent, no row written, no world held
 * here. A row placed before any composition exists — `prime` places the cells before the engine
 * reads the rows — takes the pose the session opens on, `parent · local`, and is linked at the
 * first frame; from then on this module composes nothing — but for a parent the composition
 * refuses a slot while its kernels compile (`Engine.composePlacements`): its rows take that pose
 * again at each frame, until a later one makes its slot.
 * A row drawn from an animated core node's own mesh (`PlacedMesh.sources`) is shown only while
 * that mesh is — it and every node above it visible —, the rule a loaded model's mesh follows
 * (`session/world/models/models.ts`). A host mesh whose `castShadow` changed, and a source mesh
 * shown or hidden, have their rows' flags written again: one rewrite of the mesh's rows. While
 * the frame says its rows are hidden (`CellFrame.hidden`: the view only loads the cells and no
 * world DAG's words hide them) every row is written parked, its place kept, and written again as
 * the frame says they draw; a row that rests (`PlacedMesh.resting`: its cell only loaded and no
 * HLOD 0 actor of it drawn) is written parked too. Whether a row draws is one test (`rowDrawn`),
 * which writes its flag and tells whether its flag still says so. A placed model's world tells
 * the frame the nodes it hides (`CellFrame.hides`): a row hung under one is parked, its place
 * kept, and every row is written again once they change — a world's frame reads no source mesh's
 * visibility then.
 */
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import type { PlacementLink } from '../../placement/compose/gpuCompose.ts'
import { writePlacementRow } from '../../placement/rows/rows.ts'
import { nodeCasting } from '../../visibility/shader/castingMark.ts'
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import { appendTo } from '../../../../math/src/sequence/counts.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { resolveCameraWorld } from '../../camera/world.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import type { PlacedMesh, RowLink, createTouchedRows } from './rows.ts'

/** A cell's node on its row: its mesh, the row, the core node it hangs under and its pose there. */
export type Placement = {
  mesh: PlacedMesh
  row: number
  parent: Object3D
  local: Float64Array
}

/** What a composition holds of the rows: the parent of the composition each core parent is — its
 *  rows linked to it —, and the links the rows a batch wrote are to take, by parent. */
type Composed = { slots: Map<Object3D, object>; pending: Map<Object3D, PlacementLink[]> }

/**
 * The world a partition's scene hangs in: its model's, when a world draws it (the scene's own
 * nodes stand in the model's frame, never in the world's, `session/world/models/models.ts`), and the
 * session's composition (`compose`, `Engine.composePlacements`) when it has one, with what it holds
 * of the rows (`composed`) — both lent for a call (`cells.ts`, `lend`).
 */
export type CellFrame = {
  world?: () => Float64Array
  /** A core parent's world in the scene's frame where the placement poses it, none where it stands
   *  as its file put it (`session/world/models/placementPose.ts`): a placed model's own pose. */
  parentWorld?: (parent: Object3D) => Float64Array | undefined
  /** A placed model's own object of each streamed core node's mesh, and the mesh of each such
   *  object (`session/world/models/placedRows.ts`): what a row drawn from that mesh reads its skin
   *  and weights from in that placement. Unset — a scene drawn alone —, the mesh itself. */
  objects?: {
    object(mesh: Mesh<object>): Mesh<object>
    mesh(object: Mesh<object>): Mesh<object>
  }
  /** Whether the rows draw nothing, whatever else says: the cells are loaded and not activated, or
   *  the placement they place is hidden. */
  hidden?: boolean
  /** The nodes of the scene a placed model's world hides (`session/world/models/nodeRows.ts`): a
   *  row hung under one, or drawn from a source mesh among them, draws nothing. Unset — a scene
   *  drawn alone —, a row drawn from a source mesh is shown as that mesh is (`sourceShown`). */
  hides?: ReadonlySet<Object3D>
  /** The session's composition: false where it took none of `links` — a parent's first, while its
   *  kernels compile (`Engine.composePlacements`) —, a composition that answers nothing taking
   *  them. */
  compose?: (
    parent: object,
    world: ArrayLike<number>,
    links: readonly PlacementLink[],
    whole: boolean,
  ) => boolean | void
  composed?: Composed
}

/** Whether a host mesh of `mesh` changed how it casts (`castShadow`) since its rows were written.
 *  Read by index, as every walk of `staleMeshes`, which runs each frame on every mesh: no closure.
 *  @internal exported for its tests. */
export function castsMoved(mesh: PlacedMesh) {
  const { nodes, casting } = mesh
  let moved = false
  for (let at = 0; at < nodes.length; at++) {
    const now = nodeCasting(nodes[at])
    moved ||= now !== casting[at]
    casting[at] = now
  }
  return moved
}

/** Whether row `row` of link `at` of `mesh` is shown: always, unless it is drawn from a source
 *  mesh, then while that mesh and every node above it are visible. */
const sourceShown = (mesh: PlacedMesh, at: number, row: number) => {
  const source = mesh.sources?.[at][row]
  return !source || rootedUnder(source, null, true)
}

/** Whether row `row` of `mesh` on link `at` draws, hung under `parent`: the frame does not hide the
 *  rows (`CellFrame.hidden`), the row does not rest (`PlacedMesh.resting`), and it hangs under no
 *  node the frame hides, nor is drawn from one (`CellFrame.hides`) — a scene drawn alone: as its
 *  source mesh is. What a row's flag is written by and read against. O(1). */
const rowDrawn = (
  frame: CellFrame,
  mesh: PlacedMesh,
  at: number,
  row: number,
  parent: Object3D | undefined,
) => {
  if (frame.hidden || mesh.resting?.has(row)) return false
  const { hides } = frame
  if (!hides) return sourceShown(mesh, at, row)
  const source = mesh.sources?.[at][row]
  return !hides.has(parent!) && !(source && hides.has(frame.objects?.mesh(source) ?? source))
}

/** Whether a row of `mesh` drawn from a source mesh draws otherwise than its flag says, in a frame
 *  told no node it hides: that mesh was shown or hidden since the row was written. Read by index,
 *  as `castsMoved`: no closure.
 *  @internal exported for its tests. */
export function shownMoved(frame: CellFrame, mesh: PlacedMesh) {
  const { sources } = mesh
  if (!sources) return false
  for (let at = 0; at < sources.length; at++) {
    const column = sources[at]
    // A hole, as `some` skips one.
    if (!column) continue
    const { live } = mesh.links[at].placements!
    for (let row = 0; row < column.length; row++)
      if (column[row] && (live[row] === 1) !== rowDrawn(frame, mesh, at, row, undefined))
        return true
  }
  return false
}

/** Whether each frame's rows were last written hidden, and the nodes it hid then. */
const wasHidden = new WeakMap<CellFrame, boolean>()
const hidUnder = new WeakMap<CellFrame, ReadonlySet<Object3D> | undefined>()

/** `stale` the meshes of the frame `frame` whose rows are to be written again: a host mesh whose
 *  `castShadow` changed, a source mesh shown or hidden, or every one when the frame's rows flipped
 *  between hidden and drawn, or the nodes it hides changed (`CellFrame.hides`), since the last
 *  call. A frame told what it hides reads no source mesh: what it is told is all that moves. */
function staleMeshes(frame: CellFrame, stale: Set<PlacedMesh>, meshes: Iterable<PlacedMesh>) {
  const hidden = !!frame.hidden,
    { hides } = frame,
    flipped = hidden !== (wasHidden.get(frame) ?? false) || hides !== hidUnder.get(frame)
  wasHidden.set(frame, hidden)
  hidUnder.set(frame, hides)
  stale.clear()
  // `castsMoved` first: it records each host mesh's flag whatever the sources say.
  for (const mesh of meshes)
    if (castsMoved(mesh) || (!hides && shownMoved(frame, mesh)) || flipped) stale.add(mesh)
}

/** The link of row `row` of `link`'s rows at `local`: the one shape a row is linked by. */
const linkOf = (link: RowLink, row: number, local: Float64Array): PlacementLink => ({
  rows: link.placements!,
  index: row,
  local,
})

/** The rows held, asked once a walk: a `follow` that opens a slot walks them, then walks them again
 *  for the meshes whose flags changed. */
type HeldRows = () => Iterable<readonly Placement[]>

/** The rows `held` holds under the parents `wanted` names, as links, by parent. */
function linksByParent(held: Iterable<readonly Placement[]>, wanted: Set<Object3D>) {
  const groups = new Map<Object3D, PlacementLink[]>()
  for (const placements of held)
    for (const { mesh, row, parent, local } of placements) {
      if (!wanted.has(parent)) continue
      for (const link of mesh.links) appendTo(groups, parent, linkOf(link, row, local))
    }
  return groups
}

/** What the writes keep: the parents in use, what each composition holds of them. */
interface Writes {
  touched: ReturnType<typeof createTouchedRows>
  frame: CellFrame
  /** Every row placed: what a parent's slot is made with, where a `follow` finds the rows it
   *  writes again. */
  held: HeldRows
  /** The core parents in use: the rows hang under them. */
  parents: Set<Object3D>
  /** By composition — a session's, lent by each frame (`CellFrame.compose`) —, what it holds:
   *  gone with its session, the next makes its own slots, with every row held. */
  composed: WeakMap<object, Composed>
  slotWorld: Float64Array
  product: Float64Array
  stale: Set<PlacedMesh>
  /** The parents a `settle` or a `follow` opens slots for, and those of them it was refused. */
  opening: Set<Object3D>
  refused: Set<Object3D>
}

/** The world of `parent` in the world the rows stand in: its own now — as the placement poses it
 *  (`CellFrame.parentWorld`) —, times the frame's. */
const worldOf = (w: Writes, parent: Object3D) => {
  const own = w.frame.parentWorld?.(parent) ?? resolveCameraWorld(parent).worldMatrix,
    outer = w.frame.world?.()
  return outer ? multiplyMatrix4(w.slotWorld, outer, own) : own
}

const newComposed = (): Composed => ({ slots: new Map(), pending: new Map() })
const newLinks = (): PlacementLink[] => []
/** No row: a parent's world sent alone (`composeWebgpuPlacements`, `settleAlone`), a slot made
 *  for a parent holding none, every slot given back. */
const NO_LINKS: readonly PlacementLink[] = []

/** The slots of the parents of `opened`, each made with every row held under it. One the
 *  composition refuses — its kernels compile (`CellFrame.compose`) — has none: its rows are written
 *  as with no composition (`writeRefused`), and a later `follow` asks its slot again. */
const openSlots = (w: Writes, opened: Set<Object3D>) => {
  if (!opened.size) return
  const groups = linksByParent(w.held(), opened),
    compose = w.frame.compose!
  const { slots } = w.frame.composed!
  const { refused } = w
  refused.clear()
  for (const parent of opened) {
    const made = {}
    if (compose(made, worldOf(w, parent), groups.get(parent) ?? NO_LINKS, true) === false)
      refused.add(parent)
    else slots.set(parent, made)
  }
  writeRefused(w, refused)
}

/** The rows held under `refused`, parents the composition gave no slot, each written at its
 *  parent's world times its local (`writePosed`): each frame they stand where they are drawn until
 *  their slots are made. */
function writeRefused(w: Writes, refused: ReadonlySet<Object3D>) {
  if (!refused.size) return
  for (const placements of w.held())
    for (const at of placements) if (refused.has(at.parent)) writePosed(w, at)
}

/** Row `placement` on each link of its mesh, by the one row writer (`writePlacementRow`): shown
 *  as `rowDrawn` says, casting as its host mesh says, at `pose` when one is given. */
const writeRow = (w: Writes, placement: Placement, pose: Float64Array | null) => {
  const { mesh, row, parent } = placement
  mesh.links.forEach((link, at) => {
    const node = mesh.nodes[at]
    const casting = node ? nodeCasting(node) : 0
    const shown = rowDrawn(w.frame, mesh, at, row, parent)
    writePlacementRow(link.placements!, row, pose, shown, casting)
    w.touched.touch(link, row)
  })
}

/** Row `at` at its parent's world times its local (`writeRow`): the pose a row takes where no
 *  composition holds it — before any (`write`), or refused one (`writeRefused`) —, the product the
 *  composition makes of the same factors. */
const writePosed = (w: Writes, at: Placement) =>
  writeRow(w, at, multiplyMatrix4(w.product, worldOf(w, at.parent), at.local))

/** Row `placement`: its flags, and — `linking` — its link to its parent, made at the next
 *  `settle`. While no composition exists yet (`prime` places the cells before any engine reads
 *  the rows) it takes the pose the session opens on, `parent · local`; once the session
 *  composes, the row is linked and this module writes no pose. */
const write = (w: Writes, placement: Placement, linking = true) => {
  const { mesh, row, parent, local } = placement
  w.parents.add(parent)
  if (!w.frame.compose) return writePosed(w, placement)
  if (linking) {
    const { pending } = w.frame.composed!
    const list = entryOf(pending, parent, newLinks)
    for (const link of mesh.links) list.push(linkOf(link, row, local))
  }
  writeRow(w, placement, null)
}

const settleWrites = (w: Writes, asked: Iterable<Object3D>) => {
  const { frame, opening } = w
  if (!frame.compose) return
  const { slots, pending } = frame.composed!
  opening.clear()
  for (const parent of asked) if (!slots.has(parent)) opening.add(parent)
  for (const [parent, added] of pending) {
    const slot = slots.get(parent)
    // A slot made for a parent holding no row holds nothing of the composition's: its first
    // links are refused while the kernels compile (`CellFrame.compose`), and the parent opens
    // again, whole.
    if (slot && frame.compose(slot, worldOf(w, parent), added, false) !== false) continue
    slots.delete(parent)
    opening.add(parent)
  }
  pending.clear()
  openSlots(w, opening)
}

const followWrites = (w: Writes, meshes: Iterable<PlacedMesh>) => {
  const { frame, opening, stale } = w
  if (frame.compose) {
    const { slots } = frame.composed!
    opening.clear()
    for (const parent of w.parents) {
      const slot = slots.get(parent)
      if (slot) frame.compose(slot, worldOf(w, parent), NO_LINKS, false)
      else opening.add(parent)
    }
    openSlots(w, opening)
  }
  staleMeshes(frame, stale, meshes)
  if (!stale.size) return
  for (const placements of w.held())
    for (const at of placements) if (stale.has(at.mesh)) write(w, at, false)
}

export function createPlacementWrites(
  touched: ReturnType<typeof createTouchedRows>,
  frame: CellFrame,
  held: HeldRows,
) {
  const w: Writes = {
    touched,
    frame,
    held,
    parents: new Set<Object3D>(),
    composed: new WeakMap(),
    slotWorld: new Float64Array(MATRIX_VALUES),
    product: new Float64Array(MATRIX_VALUES),
    stale: new Set<PlacedMesh>(),
    opening: new Set<Object3D>(),
    refused: new Set<Object3D>(),
  }
  return {
    write: (placement: Placement, linking = true) => write(w, placement, linking),
    /** The rows `write` took since the last `settle` are linked to their parents: a parent with a
     *  slot is given them, one without — or whose slot, made while it held no row, the composition
     *  refused them — has its slot made with every row it holds. */
    settle: (asked: Iterable<Object3D>) => settleWrites(w, asked),
    /** Each slot is sent its parent's world as it stands now — the composition alone decides
     *  whether it moved (`settleSlot`) —, a parent in use without a slot (its rows placed before
     *  the session composed) has one made, and the rows of a mesh whose host meshes'
     *  `castShadow` changed, or one of whose source meshes was shown or hidden, or every one once
     *  the frame hid the rows or stopped hiding them, have their flags written again. */
    follow: (meshes: Iterable<PlacedMesh>) => followWrites(w, meshes),
    /** Every row given back (`leave`): each slot is given back to the composition lent now, which
     *  frees it — whatever world it is handed —; a parent the rows hang under again is given one
     *  anew, with every row it holds, at the next `follow`. */
    close() {
      const { compose, composed } = w.frame
      if (compose && composed) {
        for (const slot of composed.slots.values()) compose(slot, w.slotWorld, NO_LINKS, true)
        w.composed.delete(compose)
      }
      w.parents.clear()
    },
    /** What composition `compose` holds of the rows — made at the first ask, unless not to `make`
     *  —, which a call lends with it (`CellFrame.composed`). */
    composed: (compose: object, make = true) =>
      make ? entryOf(w.composed, compose, newComposed) : w.composed.get(compose),
  }
}
