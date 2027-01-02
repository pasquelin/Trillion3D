import { followBlendScene } from '../../blend/resources.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { holdOffsetReach, holdsOffsetReach } from '../../geometry/dag/placement/rootReach.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import {
  OBJECT_VIEW_BITS,
  objectBits,
  carriedByMovingBody,
  objectHoldsSwitches,
  objectOffsetRow,
  type RootOffsetRow,
  switchesOfObject,
} from '../../geometry/rows/page/offsetRow.ts'
import { ANY_RANK, rootsRevision, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { placementCell } from '../../geometry/partition/rowCells.ts'
import type { GraphRasters } from '../../materials/graph/graphRasters.ts'
import { wpoProgramOf } from '../../materials/graph/wpoProgram.ts'
import { rootSource } from '../../placement/hidden.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { offsetSwitchEdits } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { MOBILITY_SHADOWLESS } from '../../lighting/shadows/mobilityBits.ts'
import { markRootEntries } from './movedRoot.ts'
import { noteDeformed } from './movedGeometry.ts'

/**
 * What a root's offsets ask of the cuts and the shadows: the vertices of a surface that wires a
 * `worldPositionOffset` lie where the offset puts them, not where the page bounds them. The most a
 * surface says its offset moves a vertex along an axis (`maxWorldPositionOffset`, in metres; 0 says
 * nothing and grows nothing), the greatest over the root's surfaces, is the root's reach, in its own
 * units, added to its deformation's (`holdOffsetReach`): every cut — the CPU's, the GPU's by the root's
 * mark — grows the bounds of its pages by it (`markRootEntries`).
 *
 * Read once for each change, never each image: which roots wear an offset the session holds
 * (`GraphRasters.offsets`) is decided by their pages' surfaces — read once for the list of pages the
 * placements of a primitive share, again when a surface's offset facts moved (`MaterialTable.offsetEpoch`),
 * the roots changed, or a switch of a node was written anywhere (`offsetSwitchEdits`). An image then
 * walks the roots that wear an offset alone: reads their object's switches (`objectOffsetRow`), held
 * in `RootOffsets` for the rows (`PageInfo.wpo` and the words beside it) and, for the shadow raster,
 * in the placements' mobility words (`MOBILITY_OFFSET_SILENT`, `MOBILITY_OFFSET_KEEPS_CACHE`) and
 * their distances: the raster's cull decides, per map and per cluster, which pages an evaluated
 * offset invalidates (`pagedShadowRenderCullViews`). Only the object that asks `always` is declared to the
 * shadow scheduler (`noteDeformed`) every image, whatever it wears.
 */
interface RootFacts {
  /** The greatest `maxWorldPositionOffset` of the root's surfaces that wear an offset, metres. */
  readonly most: number
  /** Whether one of them evaluates the offset whatever its object and the distance say. */
  readonly always: boolean
}

/** What the surfaces of `pages` ask: none for pages whose surfaces move no vertex the session holds. */
function readFacts(pages: readonly PageRec[], rasters: GraphRasters): RootFacts | undefined {
  let most = 0,
    always = false,
    moves = false
  for (const { material } of pages) {
    const program = material.graph && wpoProgramOf(material, rasters.textures, rasters.closures)
    if (!program || !rasters.offsets.includes(program)) continue
    moves = true
    most = Math.max(most, material.maxWorldPositionOffset ?? 0)
    always ||= material.alwaysEvaluateWorldPositionOffset === true
  }
  return moves ? { most, always } : undefined
}

/** What was read of a list of pages (the placements of a primitive share it), and the epoch of the
 *  surfaces' offset facts and the session's offsets it was read under. */
const read = new WeakMap<
  readonly PageRec[],
  { epoch: number; rasters: GraphRasters; facts: RootFacts | undefined }
>()

/** What the surfaces of `pages` ask (`readFacts`), read once for as long as the epoch stands. */
function factsOf(pages: readonly PageRec[], epoch: number, rasters: GraphRasters) {
  let held = read.get(pages)
  if (!held || held.epoch !== epoch || held.rasters !== rasters)
    read.set(pages, (held = { epoch, rasters, facts: readFacts(pages, rasters) }))
  return held.facts
}

/** The smallest scale of a root's world, which turns a distance in the world into the most it can
 *  be in the root's own units. */
function smallestScale({ world: { elements: e } }: ClusterRoot<PageRec>) {
  const axis = (at: number) => length3(e[at]!, e[at + 1]!, e[at + 2]!)
  return Math.max(Math.min(axis(0), axis(4), axis(8)), 1e-6)
}

/** How far the offsets of `root`, of `most` metres, may move a vertex, in its units: 0 where `row` says they are not evaluated. */
const reachOf = (root: ClusterRoot<PageRec>, row: RootOffsetRow, most: number) =>
  row.evaluate || row.always ? most / smallestScale(root) : 0

/** The centre of a root's local bounds, in its primitive's space; the origin for a root with none. */
function boundsCentre(root: ClusterRoot<PageRec>, into: [number, number, number]) {
  const box = root.localBox
  const valid = !!box && box[3]! >= box[0]!
  for (let a = 0; a < 3; a++) into[a] = valid ? (box![a]! + box![3 + a]!) / 2 : 0
  return into
}

/** What an image last scanned: the epoch of the surfaces' facts, the roots and their count, the
 *  switches written and the session's offsets. */
interface Scanned {
  epoch: number
  roots: unknown
  length: number
  revision: number
  switches: number
  rasters: GraphRasters
  /** The root writes followed (`rootsRevision`). */
  writes: number
}
const scanned = new WeakMap<object, Scanned>()

/** The first rank whose root's offsets are to be read: 0 where something they depend on moved since the last scan, that of the first
 *  root that joined where nothing else did, none past the last. */
function staleFrom(rt: WebgpuPagesRuntime, epoch: number) {
  const last = scanned.get(rt.vis.rootOffsets),
    roots = rt.layout.selectionRoots,
    revision = rt.layout.rootIndex.revision,
    switches = offsetSwitchEdits(),
    { rasters } = rt.vis
  const stands =
    last &&
    last.epoch === epoch &&
    last.roots === roots &&
    last.length <= roots.length &&
    last.revision === revision &&
    last.switches === switches &&
    last.rasters === rasters
  const from = stands ? last.length : 0
  if (stands && from === roots.length) return from
  scanned.set(rt.vis.rootOffsets, {
    epoch,
    roots,
    length: roots.length,
    revision,
    switches,
    rasters,
    writes: from ? last!.writes : rootsRevision(),
  })
  return from
}

/** A root's pages were or are `pages`, others than the last scan read: where they wear an offset, the
 *  next image reads the roots again. */
export function offsetsMoved(rt: WebgpuPagesRuntime, pages: readonly PageRec[]) {
  const { rootOffsets, rasters, materialTable } = rt.vis
  if (rootOffsets && factsOf(pages, materialTable.offsetEpoch, rasters)) scanned.delete(rootOffsets)
}

/**
 * Follows the offsets of the session's roots for this image: reads them again where something they
 * depend on changed (`readRoots`), then declares to the shadow scheduler every root that casts and
 * whose node asks `always`, with its instance bounds alone: the pages its offset moves vertices in
 * are marked as the raster draws them.
 */
export function followOffsets(rt: WebgpuPagesRuntime) {
  const from = staleFrom(rt, rt.vis.materialTable.offsetEpoch)
  if (!from || from < rt.layout.selectionRoots.length) readRoots(rt, from)
  if (from) followWritten(rt)
  // What those reads wrote themselves is no change to follow.
  scanned.get(rt.vis.rootOffsets)!.writes = rootsRevision()
  for (const rank of rt.vis.rootOffsets.always())
    if (!(rt.lights.mobility.words[rank] & MOBILITY_SHADOWLESS)) noteDeformed(rt, rank, 0)
}

/** The switches that say what the views of its owner see of the object of `root`: its node's, the defaults for a row of a cell's
 *  instanced HLOD actor, which stands as its object's mesh but not as what its owner's views see of it. */
function switchesOfRoot(root: ClusterRoot<PageRec>, node: Object3D | undefined) {
  const switches = switchesOfObject(node)
  const at = placementCell(root.placement)
  return at?.actor === undefined
    ? switches
    : { ...switches, ownerNoSee: false, onlyOwnerSee: false }
}

/** Whether `node` orders its surfaces among those they meet (`Object3D.renderOrder`, not a switch: an animation plays it
 *  into its own field): its row carries the order, which the coplanar layers read (`../../placement/coplanar/`). */
const ordered = (node: Object3D | undefined) => (node?.renderOrder ?? 0) !== 0

/** Whether root `rank`, written, may say otherwise of its offsets: its reach follows its scale, and a body that moves carries it
 *  or no more (`carriedByMovingBody`). */
function saysOtherwise(rt: WebgpuPagesRuntime, rank: number, asked: Carried) {
  const root = rt.layout.selectionRoots[rank],
    row = rt.vis.rootOffsets.rowOf(rank)
  if (!root || root.left) return !!row
  if (row?.worn && !holdsOffsetReach(root, reachOf(root, row, row.most))) return true
  const node = rootSource(root)
  if (node === asked.node) return asked.carried !== !!row?.carried
  asked.node = node
  asked.carried = carriedByMovingBody(node)
  return asked.carried !== !!row?.carried
}
/** The last node asked for what carries it: an instanced mesh's roots, written together, ask once. */
interface Carried {
  node: Object3D | undefined
  carried: boolean
}

/** The roots written since the last image that may say otherwise of their offsets, read again. */
function followWritten(rt: WebgpuPagesRuntime) {
  const last = scanned.get(rt.vis.rootOffsets)!,
    to = rootsRevision()
  if (last.writes === to) return
  const asked: Carried = { node: undefined, carried: false }
  let changed = false
  const look = (rank: number) => {
    if (saysOtherwise(rt, rank, asked) && readRoot(rt, rank)) changed = true
  }
  for (let write = last.writes; write < to; write++) {
    const rank = writtenRank(write)
    if (rank !== ANY_RANK) {
      look(rank)
      continue
    }
    // A write no longer kept, or one that names no root: every root is looked at.
    for (let each = 0; each < rt.layout.selectionRoots.length; each++) look(each)
    break
  }
  if (changed) followBlendRecords(rt)
}

/** The transparent items carry the words of their roots in their records. */
function followBlendRecords(rt: WebgpuPagesRuntime) {
  const { blendState, gpu } = rt
  if (gpu.device && blendState.blendGpu.length) followBlendScene(rt, gpu.device)
}

/** Reads root `rank`: whether it wears an offset the session holds, its reach, the bits of its object
 *  and the words of its row, written again where they changed: whether they did, or its reach. One let go for good says nothing. */
function readRoot(rt: WebgpuPagesRuntime, rank: number) {
  const { rootOffsets: held, rasters, materialTable } = rt.vis,
    { viewHidden, selectionRoots: roots } = rt.layout
  const root = roots[rank]!,
    facts = root.left ? undefined : factsOf(root.pages, materialTable.offsetEpoch, rasters)
  const node = root.left ? undefined : rootSource(root),
    switches = node && objectHoldsSwitches(node) ? switchesOfRoot(root, node) : undefined
  // A root that wears no offset is held only to be declared every image (`always`), or to carry the bits of its
  // object (`objectBits`: first person, holdout, lets the contact shadow rays through, its light groups, takes no
  // tyre mark, what its views see of it), its marked depth — a node that holds no switch has none of them —, its
  // order (`ordered`), or that a body that moves carries it (`carriedByMovingBody`): it takes no tyre mark.
  const carried = carriedByMovingBody(node)
  const row =
    facts ||
    switches?.shadowCache === 'always' ||
    (switches && (objectBits(switches) !== 0 || switches.renderMarkedDepth)) ||
    ordered(node) ||
    carried
      ? objectOffsetRow(node, boundsCentre(root, [0, 0, 0]), facts, switches, carried)
      : undefined
  // Its bounds grow while its offset may be evaluated, wherever the camera is: the object’s own
  // switch off, no surface always evaluating, they do not.
  const grew = holdOffsetReach(rt, rank, facts ? reachOf(root, row!, facts.most) : 0)
  const changed = held.hold(rank, row)
  // What its views see of it: the roots they may not draw follow it (`hiddenFromViews`); a bit already so changes nothing.
  viewHidden.setViewed(rank, ((row?.bits ?? 0) & OBJECT_VIEW_BITS) !== 0)
  // The words of its clusters changed — the switches of its object are its placement's record —,
  // or its reach: no pose moved.
  if (changed) {
    rt.layout.clusters.placementInfo.mark(rank)
    // The shadow raster reads the object's switches in the placement's mobility words.
    rt.lights.mobility.touch(rank)
    // Its order decides which of the placements lying in one plane with it shows.
    rt.vis.coplanar?.looked(rank)
  }
  if (grew || changed) markRootEntries(rt, root, 0, root.pages.length - 1)
  return grew || changed
}

/** Reads the roots from rank `from` on (`readRoot`). */
function readRoots(rt: WebgpuPagesRuntime, from: number) {
  const { length } = rt.layout.selectionRoots
  for (let rank = from; rank < length; rank++) readRoot(rt, rank)
  // The roots the session no longer holds keep no row.
  rt.vis.rootOffsets.shrink(length)
  rt.layout.viewHidden.trim(length)
  followBlendRecords(rt)
}
