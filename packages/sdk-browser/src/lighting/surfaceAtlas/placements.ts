import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { DEFAULT_LIGHT_GROUPS_MASK } from '../../../../sdk-core/src/contracts/lightGroupsAbi.ts'
import type { MeshImprints } from '../../../../sdk-core/src/lighting/meshImprintsFile.ts'
import { meshImprintsFromBounds } from '../../../../sdk-core/src/lighting/surfaceAtlas/boundsImprints.ts'
import {
  invalidatePlacement,
  removePlacement,
  setPlacement,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/placements.ts'
import type { SurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import { imprintRootVisible } from '../distanceField/objectTable.ts'
import {
  beginRead,
  createPlacedIndex,
  endRead,
  firstRank,
  listPlaced,
  placedAt,
  rootsOfPlaced,
  sameWorld,
  type PlacedIndex,
} from '../distanceField/placedIndex.ts'
import { hardwareRayTracing } from '../rays/hardwareRayTracing.ts'
import { rootsRevision, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { createWrittenItems } from '../../geometry/selection/writtenItems.ts'
import { createReading, POLL_ALL, POLL_NONE } from './placementsReading.ts'
import { createPartRead } from './rereadPart.ts'
import { createToldIndex } from './toldIndex.ts'
import type { VisMaterial } from '../../visibility/materialType.ts'
import { surfaceEmitsLight } from '../../materials/surface/surfaceEmission.ts'
import type { TrackedRoot } from '../distanceField/objectTracker.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/**
 * THE PLACEMENTS THE SURFACE ATLAS FOLLOWS, kept level with the cut's roots: a root whose mesh keeps
 * imprints is a placement of them (the roots that place the same mesh at the same world — one for each
 * primitive of a mesh — are one), and the HLOD cells' imprints are placed by the stand-ins the cells'
 * fields are (`../distanceField/hlodObjects.ts`), the very roots the distance fields' scene placed
 * (`MeshFieldScene.roots`), while the cut draws their actors. A placement is told to the cache
 * (`setPlacement`) when it appears, moves or is shown again, and forgotten (`removePlacement`) when
 * its root is gone or hidden; one whose material was written since is told again what it wears and
 * invalidated, its pages captured again. Each placement has a number — a small whole number, kept
 * while it stands — that names it to the tables and to the raster of the imprints; a whole read of
 * the roots finds it by what it places and the world it stands at now (`placedIndex.ts`, the
 * distance fields' too), so a placement that moved is the same one when the roots are read again as
 * a whole.
 *
 * The roots are read as they are, never changed. The whole table is walked again only when the roots'
 * list changed shape; an image otherwise polls the placements it holds, and only when what a poll reads
 * may have moved: a root (`rootsRevision`), a surface they wear (`surfaceJournals`), an object's light
 * groups (`rootOffsets.channelsRevision`) or how the rays are traced (`hardwareRayTracing`).
 */

/** The roots the cache's placements follow, and the reflections' hit table ranks (`hitInstances.ts`): the
 *  ones the distance fields' scene placed, the HLOD cells' stand-ins among them, else the cut's. The one
 *  spelling of that list. */
export const cacheRootsOf = (rt: Pick<WebgpuPagesRuntime, 'distanceFields' | 'layout'>) =>
  rt.distanceFields?.scene.meshes.roots ?? rt.layout.selectionRoots

/** What the placements read of a root beyond what the distance fields' tracker does: the surface
 *  it wears, which says how it is captured. */
export interface ImprintRoot extends TrackedRoot {
  /** Whether its primitive was cut at run time (`ClusterRoot.runtime`): it has no compiled imprints, and its box, `localBox`, makes them. */
  readonly runtime?: boolean
  readonly localBox?: Float64Array
  readonly worn?: { readonly surface: Worn }
}

/** What a placement reads of a surface a root wears. */
interface Worn {
  readonly version: number
  readonly transparent: boolean
  readonly emissive: readonly number[]
  readonly graph?: VisMaterial['graph']
}

/** A placement held: its number, the root it follows, every root of the list that stands as it does (the roots of
 *  one mesh at one world, its root among them), the imprints of its mesh and what it was last told as. */
interface Held {
  readonly id: number
  /** Its place among the placements held, in the order they came (`createPolls`). */
  slot: number
  root: ImprintRoot
  roots: readonly ImprintRoot[]
  readonly imprints: MeshImprints
  /** The world it was last told at: where a whole read of the roots finds the placement it stands
   *  for (`placedAt`). */
  readonly world: Float64Array
  /** The rank of its root in the list last read (`createRanker`). */
  rank: number
  version: number
  live: boolean
  /** Whether the cache followed it when it was last told: not one too small for an imprint (`setPlacement`). */
  followed: boolean
  /** The list of surfaces it was last told it wears, by its share number (`shareOf`): none before, or for no number. */
  share: ShareNode | undefined
  surfaceVersion: number
  /** Whether it was last told it lights the scene (`emitsLight`). */
  emissive: boolean
  shown: number
  channels: number
}

/** The matrix of `root`, by column. */
const worldOf = (root: ImprintRoot) => root.world.elements

/** What the placements of a scene keep between two syncs. */
export interface PlacementState {
  /** The placements the last sync polled. */
  polled: number
  byMesh: Map<MeshImprints['mesh'], MeshImprints>
  byCell: Map<MeshImprints['mesh'], MeshImprints>
  held: Set<Held>
  ids: Map<number, Held>
  free: number[]
  /** The share numbers by mesh (`shareOf`), as long as a placement held was last told one of them
   *  (`holdShare`), and how many were given. */
  shares: Map<MeshImprints['mesh'], ShareNode>
  shareCount: number
  surfaces: WeakMap<object, number>
  surfaceCount: number
  /** The imprints made from the box of each run-time primitive, by that box (shared by all its placements), and whether the setting
   *  `runtimeMeshImprints` asks for them as the roots were last read. */
  fromBounds: WeakMap<Float64Array, MeshImprints>
  runtimeCount: number
  runtimeImprints: boolean
  nextId: number
  /** Moves when the placements the cache holds or the roots they stand for may have changed. */
  version: number
  /** A root a placement stands for was retired by a class move since the roots were last read: the
   *  next sync reads them again, the generation drawn now standing for it (`pollEntry`). */
  stale: boolean
  /** The placements that no longer stand where their roots do: one of them retired, moved away from the others or moved
   *  while hidden, or another placement met. The next read of the roots reads theirs again (`rereadPart.ts`). */
  readonly strayed: Set<Held>
  /** The placements held by what they place and where; none where the roots are read as a whole alone. */
  told?: ReturnType<typeof createToldIndex<Held>>
  /** Whether the record of a surface is held on what it wore (`MaterialTable.holds`), and whether a
   *  placement of the last poll wears one: polled again until its hold ends. */
  holds: (surface: object) => boolean
  holding: boolean
}

/** A number for each surface met, from 0. */
function surfaceId(state: PlacementState, surface: object) {
  const known = state.surfaces.get(surface)
  if (known !== undefined) return known
  state.surfaces.set(surface, state.surfaceCount)
  return state.surfaceCount++
}

/** @internal The imprints a root places: those made from the box of a run-time primitive where the
 *  setting asks, else its mesh's, or its cell's. */
export function imprintsOf(state: PlacementState, root: ImprintRoot) {
  if (root.runtime) return state.runtimeImprints ? boundsImprintsOf(state, root) : undefined
  return root.field
    ? state.byCell.get(root.field.mesh)
    : root.mesh === undefined
      ? undefined
      : state.byMesh.get(root.mesh)
}

/** The imprints of a run-time primitive, made once from its box: its own number, below zero where no compiled mesh's is. */
function boundsImprintsOf(state: PlacementState, root: ImprintRoot) {
  const box = root.localBox
  if (!box) return undefined
  let imprints = state.fromBounds.get(box)
  if (!imprints)
    state.fromBounds.set(box, (imprints = meshImprintsFromBounds(-1 - state.runtimeCount++, box)))
  return imprints
}

/** The ones of `roots` a capture draws. */
const shownRoots = (roots: readonly ImprintRoot[]) =>
  roots.filter((root) => imprintRootVisible(root, hardwareRayTracing()))

/** A number that names which of `roots` are shown, 0 for none of them. */
function shownOf(roots: readonly ImprintRoot[], hardware: boolean) {
  let shown = 0
  for (let at = 0; at < roots.length; at++)
    if (imprintRootVisible(roots[at], hardware)) shown ^= Math.imul(at + 1, 0x9e3779b1)
  return shown
}

/** A sum that moves when a surface `roots` wear is written. */
function surfacesVersion(roots: readonly ImprintRoot[]) {
  let version = 0
  for (let at = 0; at < roots.length; at++) version += roots[at].worn?.surface.version ?? 0
  return version
}

/** Whether `roots` wear a surface whose record is held: the captures would show it as it was. */
function wearsHeld(state: PlacementState, roots: readonly ImprintRoot[]) {
  for (let at = 0; at < roots.length; at++) {
    const { worn } = roots[at]
    if (worn && state.holds(worn.surface)) return true
  }
  return false
}

/** The share numbers of the placements of a mesh by the surfaces its shown primitives wear, in their order: a node a
 *  surface (`surfaceId`), each holding the number of the list that ends there, -1 before one is given. */
interface ShareNode {
  id: number
  readonly next: Map<number, ShareNode>
  /** The node it follows, none for a mesh's first, and what that holds it by: its surface's number there (`next`), or
   *  its mesh in `shares`. */
  readonly before: ShareNode | undefined
  readonly key: number
  /** The placements held that were last told the list that ends at it (`Held.share`). */
  told: number
}

const shareNode = (before: ShareNode | undefined, key: number): ShareNode => ({
  id: -1,
  next: new Map(),
  before,
  key,
  told: 0,
})

/** The node of the number the placements of one mesh whose shown primitives — those of `roots` a capture draws,
 *  `hardware` how the rays are traced — wear the same surfaces share: theirs may copy one another. Numbers are given
 *  in the order the lists are met; none for a cell's imprints or a primitive that wears no surface. */
function shareOf(
  state: PlacementState,
  imprintsOfMesh: MeshImprints,
  roots: readonly ImprintRoot[],
  hardware: boolean,
) {
  if (imprintsOfMesh.hlodCell) return undefined
  for (let at = 0; at < roots.length; at++)
    if (imprintRootVisible(roots[at], hardware) && !roots[at].worn) return undefined
  const { mesh } = imprintsOfMesh
  let node = state.shares.get(mesh)
  if (!node) state.shares.set(mesh, (node = shareNode(undefined, mesh)))
  for (let at = 0; at < roots.length; at++) {
    if (!imprintRootVisible(roots[at], hardware)) continue
    const surface = surfaceId(state, roots[at].worn!.surface)
    let next = node.next.get(surface)
    if (!next) node.next.set(surface, (next = shareNode(node, surface)))
    node = next
  }
  if (node.id < 0) node.id = state.shareCount++
  return node
}

/** `entry` is told the list that ends at `share` (none: no number), held while a placement held was last told it
 *  (`ShareNode.told`), and lets go of the one it was told before: a node no placement held was last told, and that
 *  none follows, leaves the one before it — or `shares` — and so on back. The lists held are those the placements
 *  held wear, however many came and went, where every run-time primitive's imprints (`boundsImprintsOf`) and every
 *  surface a mesh was ever told it wears kept theirs for the session. A number let go is never given again: the
 *  cache's list of the imprints that may copy one another by it goes once their removals are taken in
 *  (`imprintSharing.ts`). Told the list it was told before, nothing is walked. */
function holdShare(state: PlacementState, entry: Held, share: ShareNode | undefined) {
  let node = entry.share
  if (share === node) return
  if (share) share.told++
  entry.share = share
  if (node) node.told--
  while (node && node.told === 0 && node.next.size === 0) {
    const { before, key } = node
    if (before) before.next.delete(key)
    else state.shares.delete(key)
    node = before
  }
}

/** The nodes `nodes` hold, theirs with them. */
function nodesIn(nodes: ReadonlyMap<number, ShareNode>): number {
  let count = 0
  for (const node of nodes.values()) count += 1 + nodesIn(node.next)
  return count
}

/** Whether a shown primitive of `roots` lights the scene by what it wears (`surfaceEmitsLight`). */
function emitsLight(roots: readonly ImprintRoot[], hardware: boolean) {
  for (let at = 0; at < roots.length; at++) {
    const { worn } = roots[at]
    if (imprintRootVisible(roots[at], hardware) && worn && surfaceEmitsLight(worn.surface))
      return true
  }
  return false
}

/** Whether a shown primitive of `roots` is opaque or masked: it wears no surface, or one that is not transparent. */
function opaqueOrMasked(roots: readonly ImprintRoot[], hardware: boolean) {
  for (let at = 0; at < roots.length; at++)
    if (imprintRootVisible(roots[at], hardware) && !roots[at].worn?.surface.transparent) return true
  return false
}

/** No world and no imprints: what `TOLD` holds between two tells, so that it keeps no root's world
 *  and no placement's imprints — those made from a run-time primitive's box are held by that box
 *  alone (`fromBounds`). */
const NO_WORLD: ArrayLike<number> = [],
  NO_IMPRINTS = undefined as unknown as MeshImprints

/** What `tell` tells the cache, written again for each placement told: the cache keeps none of it. */
const TOLD = frameRecord({
  world: NO_WORLD,
  imprints: NO_IMPRINTS,
  shareId: -1,
  emissive: false,
  opaqueOrMasked: true,
  lightGroups: DEFAULT_LIGHT_GROUPS_MASK,
})

/** Tells the cache the placement `entry` stands as its roots have it now: what its shown primitives wear, under
 *  `hardware` tracing. The placements the cache holds changed where it comes, or where the cache follows it now and
 *  did not, or no more — grown or shrunk past an imprint's least face, lit or put out. */
function tell(
  state: PlacementState,
  cache: SurfaceAtlas,
  entry: Held,
  channels: number,
  hardware: boolean,
) {
  const world = worldOf(entry.root)
  TOLD.world = world
  TOLD.imprints = entry.imprints
  const share = shareOf(state, entry.imprints, entry.roots, hardware)
  holdShare(state, entry, share)
  TOLD.shareId = share?.id ?? -1
  // A held surface lights the scene as it did.
  if (!entry.live || !wearsHeld(state, entry.roots))
    entry.emissive = emitsLight(entry.roots, hardware)
  TOLD.emissive = entry.emissive
  TOLD.opaqueOrMasked = opaqueOrMasked(entry.roots, hardware)
  TOLD.lightGroups = channels
  const followed = setPlacement(cache, entry.id, TOLD)
  if (!entry.live || followed !== entry.followed) state.version++
  entry.followed = followed
  TOLD.world = NO_WORLD
  TOLD.imprints = NO_IMPRINTS
  entry.channels = channels
  entry.version = entry.root.worldAt ?? 0
  if (!sameWorld(entry.world, world)) moveTold(state, entry, world)
  entry.live = true
}

/** `entry` told at `world`, another than before: found there from now, with those it met there. */
function moveTold(state: PlacementState, entry: Held, world: ArrayLike<number>) {
  const { told, strayed } = state
  told?.drop(entry)
  entry.world.set(world)
  told?.each(entry.imprints, entry.root, (met) => strayed.add(met).add(entry))
  told?.put(entry)
}

/** `entry` strayed where a root of it stands elsewhere than it was last told at. */
function noteStrayed({ strayed }: PlacementState, entry: Held) {
  const { roots, world } = entry
  for (let at = 0; at < roots.length; at++) {
    const stands = worldOf(roots[at])
    if ((at === 0 || stands !== worldOf(roots[0])) && !sameWorld(stands, world)) strayed.add(entry)
  }
}

/** @internal Forgets the placement `entry`: out of the cache, its share number let go, its number
 *  free. */
export function release(state: PlacementState, cache: SurfaceAtlas, entry: Held) {
  removePlacement(cache, entry.id)
  holdShare(state, entry, undefined)
  state.told?.drop(entry)
  state.held.delete(entry)
  state.ids.delete(entry.id)
  state.free.push(entry.id)
}

/** What a whole read of the roots lists: the imprints each wants placed, by the roots that place
 *  them at one world. */
type Wanted = PlacedIndex<MeshImprints, ImprintRoot>

const NO_ROOTS: readonly ImprintRoot[] = []

/** @internal A placement of `imprints` held, its root `root`, the first of `sharing`, the roots
 *  that stand as it does: under the last number let go or a new one, to be told by the poll that
 *  follows. */
export function hold(
  state: PlacementState,
  root: ImprintRoot,
  sharing: readonly ImprintRoot[],
  imprints: MeshImprints,
) {
  const id = state.free.pop() ?? state.nextId++
  const entry: Held = {
    id,
    slot: -1,
    root,
    roots: sharing,
    imprints,
    world: Float64Array.from(worldOf(root)),
    rank: -1,
    version: NaN,
    live: false,
    followed: false,
    share: undefined,
    surfaceVersion: surfacesVersion(sharing),
    emissive: false,
    shown: shownOf(sharing, hardwareRayTracing()),
    channels: DEFAULT_LIGHT_GROUPS_MASK,
  }
  state.held.add(entry)
  state.ids.set(id, entry)
  return entry
}

/** The reads of the roots `state`'s placements follow, each listing what the roots want in an
 *  index of its own; the walk of the placements held takes one step made once, what a read reads
 *  held while it runs. */
function createReread(state: PlacementState) {
  const wanted: Wanted = createPlacedIndex<MeshImprints, ImprintRoot>()
  let cache: SurfaceAtlas | undefined
  /** A placement held stands for the one the roots want at the world it was last told at, its root
   *  the first of them; else it is forgotten. */
  const claim = (entry: Held) => {
    const same = placedAt(wanted, entry.imprints, entry.root, entry.world)
    if (same < 0 || wanted.placed[same] !== entry.imprints) return release(state, cache!, entry)
    wanted.claimed[same] = 1
    entry.root = wanted.roots[firstRank(wanted, same)]
    const own = rootsOfPlaced(wanted, same, entry.roots)
    // What it is told comes of all its roots: told again where they are others, else as a poll finds them.
    if (own !== entry.roots) entry.version = NaN
    entry.roots = own
  }
  /** What root `rank` places, listed. A generation a class move replaced places nothing: its live one, at the same world, does. */
  const list = (rank: number) => {
    const root = wanted.roots[rank]
    const own = root.retired ? undefined : imprintsOf(state, root)
    if (own) listPlaced(wanted, rank, own)
  }
  /** Reads `roots` again — as a whole, or those of `part` and the placements of `among` —: the placements gone forgotten, the new
   *  ones held and handed to `held`. */
  return (
    into: SurfaceAtlas,
    roots: readonly ImprintRoot[],
    part?: ArrayLike<number>,
    among: { forEach(step: (entry: Held) => void): void } = state.held,
    held?: (entry: Held) => void,
  ) => {
    state.version++
    beginRead(wanted, roots)
    cache = into
    try {
      if (part) for (let at = 0; at < part.length; at++) list(part[at])
      else for (let rank = 0; rank < roots.length; rank++) list(rank)
      among.forEach(claim)
      for (let listed = 0; listed < wanted.count; listed++) {
        if (wanted.claimed[listed]) continue
        const root = wanted.roots[firstRank(wanted, listed)]
        const own = rootsOfPlaced(wanted, listed, NO_ROOTS)
        const entry = hold(state, root, own, wanted.placed[listed]!)
        state.told?.put(entry, wanted.hashes[listed])
        held?.(entry)
      }
      if (state.strayed.size) state.strayed.clear()
    } finally {
      endRead(wanted)
      cache = undefined
    }
  }
}

/** Whether a class move retired one of `roots` (`TrackedRoot.retired`). */
function anyRetired(roots: readonly ImprintRoot[]) {
  for (let at = 0; at < roots.length; at++) if (roots[at].retired) return true
  return false
}

/** @internal Brings the placement `entry` to the state of its roots: moved, shown or hidden, its
 *  object's light groups changed (`channelsOf`, by the placement), its material written — told
 *  again what it wears, which a write in place may change (its emission, its alpha mode), and its
 *  pages captured again, once the write is drawn: never while its record is held. A placement none of whose roots was written since it was last brought
 *  there, its channels, the rays and the surfaces as they were, is left as it is. */
export function pollEntry(
  state: PlacementState,
  cache: SurfaceAtlas,
  entry: Held,
  hardware: boolean,
  channelsOf: (rank: number) => number,
) {
  // Retired by a class move: the generation drawn now stands for it at the next read, the imprints
  // kept meanwhile.
  if (anyRetired(entry.roots)) {
    state.stale = true
    state.strayed.add(entry)
    return
  }
  const shown = shownOf(entry.roots, hardware)
  if (!shown) {
    if (entry.live) {
      removePlacement(cache, entry.id)
      entry.live = false
      state.version++
    }
    noteStrayed(state, entry)
    return
  }
  const version = entry.root.worldAt ?? 0
  const channels = channelsOf(entry.rank)
  const held = wearsHeld(state, entry.roots)
  state.holding ||= held
  const surfaceVersion = held ? entry.surfaceVersion : surfacesVersion(entry.roots)
  const worn = surfaceVersion !== entry.surfaceVersion || shown !== entry.shown
  if (worn || !entry.live || version !== entry.version || channels !== entry.channels)
    tell(state, cache, entry, channels, hardware)
  if (entry.roots.length > 1) noteStrayed(state, entry)
  if (!worn) return
  entry.surfaceVersion = surfaceVersion
  entry.shown = shown
  invalidatePlacement(cache, entry.id)
}

/** The holds of a sync told of none. */
const NONE_HELD = () => false

/** The masks of no object's light groups: what a poll of them all reads between two polls. */
const NO_CHANNELS = () => DEFAULT_LIGHT_GROUPS_MASK

/** The poll that brings each placement held to the state of its roots (`pollEntry`): the walk takes
 *  one step made once, what a poll reads held while it runs. */
function createPollAll(state: PlacementState) {
  let cache: SurfaceAtlas | undefined,
    hardware = false,
    channelsOf: (rank: number) => number = NO_CHANNELS
  const step = (entry: Held) => pollEntry(state, cache!, entry, hardware, channelsOf)
  return (into: SurfaceAtlas, channels: (rank: number) => number) => {
    cache = into
    hardware = hardwareRayTracing()
    channelsOf = channels
    try {
      state.held.forEach(step)
    } finally {
      cache = undefined
      channelsOf = NO_CHANNELS
    }
    state.polled = state.held.size
  }
}

/** The placements held listed again after a whole read of the roots, in place, in the order a poll
 *  of them all takes, each ranked anew in the list read (`createRanker`): the walk takes one step
 *  made once. */
function createHeldList(state: PlacementState, rankOfRoot: ReturnType<typeof createRanker>) {
  const entries: Held[] = []
  let roots: readonly TrackedRoot[] = [],
    listed = 0
  /** A placement held, ranked anew in the list read as a whole, listed again after the others. */
  const relisted = (entry: Held) => {
    entry.rank = rankOfRoot(entry.root, roots)
    entry.slot = listed
    entries[listed++] = entry
  }
  return (list: readonly TrackedRoot[]) => {
    roots = list
    listed = 0
    state.held.forEach(relisted)
    entries.length = listed
    return entries
  }
}

/**
 * @internal The polls of the placements `reading` finds due: none, those the root writes since
 * the last poll name alone, in the order a poll of them all takes (`createWrittenItems`), or all of
 * them (`pollAll`). Each placement reads every root of its mesh at its world, a stand-in the world
 * root it stands for (`createRanker`). After a whole read of the roots (`stale`) `listHeld` lists the placements held
 * again, in that order; a read of a part of them (`patched`) keeps the list, those let go leaving their slot.
 */
export function createPolls(
  state: PlacementState,
  reading: ReturnType<typeof createReading>,
  rankOfRoot: ReturnType<typeof createRanker>,
  pollAll: (cache: SurfaceAtlas, channelsOf: (rank: number) => number) => void,
  listHeld: (roots: readonly TrackedRoot[]) => Held[],
) {
  const written = createWrittenItems()
  /** By slot; none where one was let go since they were listed. */
  let entries: (Held | undefined)[] = [],
    roots: readonly TrackedRoot[] = []
  /** The placements a part of the roots read again owes a poll (`patched`). */
  const owed = new Set<Held>()
  const owners = (visit: (item: number, owner: number) => void) => {
    for (let at = 0; at < entries.length; at++)
      for (const root of entries[at]?.roots ?? NO_ROOTS) visit(at, rankOfRoot(root, roots))
  }
  /** The placements the writes `reading.since()` to `to`, less one, name are listed; false where a poll of them all is due. */
  const listWritten = (to: number) => {
    if (reading.since() !== to)
      return written.take(entries.length, owners, reading.since(), to, writtenRank)
    written.listed.clear()
    return true
  }
  /** Polls the placements the writes since the last poll name, and those owed; false where too many, or one
   *  naming no root, leave the poll of them all due. */
  const pollWritten = (cache: SurfaceAtlas, channelsOf: (rank: number) => number) => {
    if (!listWritten(reading.seen.roots)) return false
    const { listed } = written
    if (owed.size) {
      for (const { slot } of owed) listed.add(slot)
      listed.list.subarray(0, listed.count).sort()
    }
    const hardware = hardwareRayTracing(),
      { list, count } = listed
    for (let k = 0; k < count; k++) {
      const entry = entries[list[k]]
      if (entry) pollEntry(state, cache, entry, hardware, channelsOf)
    }
    state.polled = count
    return true
  }
  return {
    /** The placements were read as a whole from `list`: listed again (`listHeld`) for the polls
     *  that follow. */
    stale(list: readonly TrackedRoot[]) {
      roots = list
      entries = listHeld(list)
      written.forget()
      if (owed.size) owed.clear()
    },
    /** The placements the writes since the last poll name; none where they name too many or no root. */
    named() {
      if (!listWritten(rootsRevision())) return undefined
      const { list, count } = written.listed
      return Array.from({ length: count }, (_, k) => entries[list[k]]).filter((entry) => !!entry)
    },
    /** The placements of `read` were read again, and `fresh` with them for the first time, from `list`: those held take their
     *  ranks, and are polled next. */
    patched(list: readonly TrackedRoot[], read: readonly Held[], fresh: readonly Held[]) {
      roots = list
      const own = (entry: Held) => {
        entry.rank = rankOfRoot(entry.root, list)
        for (const root of entry.roots) written.own(entry.slot, rankOfRoot(root, list))
        owed.add(entry)
      }
      for (const entry of read)
        if (state.held.has(entry)) own(entry)
        else entries[entry.slot] = undefined
      for (const entry of fresh) {
        entry.slot = entries.push(entry) - 1
        own(entry)
      }
    },
    /** Polls what is due — `reread`: the list was read again —, then holds it polled at
     *  `channelsRevision`. */
    due(
      cache: SurfaceAtlas,
      channelsOf: (rank: number) => number,
      reread: boolean,
      channelsRevision: number,
    ) {
      state.polled = 0
      const due = reading.due(reread || state.holding, channelsRevision)
      state.holding = false
      if (due === POLL_NONE && !owed.size) return
      if (due === POLL_ALL || !pollWritten(cache, channelsOf)) pollAll(cache, channelsOf)
      if (owed.size) owed.clear()
      reading.polled(channelsRevision)
    },
  }
}

/** The rank, in the cut's tables, each root of a list stands as: kept for the list it was last asked of, until the list
 *  is read as a whole again (`forget`). */
function createRanker() {
  /** The place of each root of the list the ranks were last asked of, its last where it stands
   *  twice: written over in place when the list is read again, so a list of the same roots makes
   *  nothing. */
  const places = new Map<TrackedRoot, number>()
  let ranked: readonly TrackedRoot[] | undefined
  let rankedCount = -1
  /** A root its list no longer holds where it was placed is out of it: let go. */
  const sweep = (place: number, root: TrackedRoot) => {
    if (ranked![place] !== root) places.delete(root)
  }
  /** The rank, in the cut's tables, `root` of `roots` stands as — its place, or the one it stands
   *  for —, -1 for a root that is none of them. */
  const level = (roots: readonly TrackedRoot[]) => {
    if (ranked === roots && rankedCount === roots.length) return
    // The same list, grown: its first roots stand where they stood.
    const grown = ranked === roots && rankedCount < roots.length
    for (let place = grown ? rankedCount : 0; place < roots.length; place++)
      places.set(roots[place], place)
    ranked = roots
    rankedCount = roots.length
    if (!grown) places.forEach(sweep)
  }
  const rankOf = (root: TrackedRoot | undefined, roots: readonly TrackedRoot[]) => {
    level(roots)
    const place = root && places.get(root)
    return place === undefined ? -1 : (root!.standsFor ?? place)
  }
  /** The ranks read again at the next ask: the list was read as a whole again, its ranks naming other roots maybe — a
   *  compaction of the ranks keeps the list and may keep its length. */
  return Object.assign(rankOf, {
    forget: () => void (ranked = undefined),
    /** The place of each root of `roots`, none where one stands twice. */
    placesIn(roots: readonly TrackedRoot[]): ReadonlyMap<TrackedRoot, number> | undefined {
      level(roots)
      return places.size === roots.length ? places : undefined
    },
  })
}

/** `imprints` by the compiled mesh they belong to, and those of the HLOD cells by their cell. */
const imprintsByMesh = (imprints: readonly MeshImprints[]) => ({
  byMesh: new Map(imprints.filter((c) => !c.hlodCell).map((c) => [c.mesh, c])),
  byCell: new Map(imprints.filter((c) => c.hlodCell).map((c) => [c.mesh, c])),
})

/** @internal No placement held, for the meshes whose imprints are `imprints`. */
export function emptyPlacementState(imprints: readonly MeshImprints[]): PlacementState {
  return {
    polled: 0,
    ...imprintsByMesh(imprints),
    held: new Set<Held>(),
    ids: new Map<number, Held>(),
    free: [],
    shares: new Map(),
    shareCount: 0,
    surfaces: new WeakMap<object, number>(),
    surfaceCount: 0,
    fromBounds: new WeakMap(),
    runtimeCount: 0,
    runtimeImprints: false,
    nextId: 0,
    version: 0,
    stale: false,
    strayed: new Set<Held>(),
    holds: () => false,
    holding: false,
  }
}

/** The ranks `rankOfRoot` gives the roots `shown` in `roots`, each once, none for a root that is not in them. */
function distinctRanks(
  shown: ReturnType<typeof shownRoots>,
  roots: readonly TrackedRoot[],
  rankOfRoot: ReturnType<typeof createRanker>,
) {
  const ranks: number[] = []
  for (const root of shown) {
    const rank = rankOfRoot(root, roots)
    if (rank >= 0 && !ranks.includes(rank)) ranks.push(rank)
  }
  return ranks
}

/** What a sync of the placements reads and lists them again with (`createImprintPlacements`). */
type Syncing = {
  state: PlacementState
  reading: ReturnType<typeof createReading>
  polls: ReturnType<typeof createPolls>
  rankOfRoot: ReturnType<typeof createRanker>
  reread: ReturnType<typeof createReread>
  part: ReturnType<typeof createPartRead>
}

/** The placements listed again from `roots`: as a whole where the roots or the scene's shape are others (`reading`), the run-time
 *  imprints switched or the imprints are others; the roots that changed alone (`rereadPart.ts`) where the list only grew or a
 *  poll met a placement a class move retired (`stale`). Whether they were read as a whole. */
function relist(
  { state, reading, polls, rankOfRoot, reread, part }: Syncing,
  cache: SurfaceAtlas,
  roots: readonly TrackedRoot[],
  epoch: number,
  runtimeImprints: boolean,
) {
  const grown = reading.grown(roots, epoch)
  const changed = reading.changed(roots, epoch)
  const switched = runtimeImprints !== state.runtimeImprints
  if (!changed && !switched && !state.stale) return false
  state.runtimeImprints = runtimeImprints
  state.stale = false
  if (!switched && (grown || !changed) && part.read(cache, roots)) return false
  reread(cache, roots)
  rankOfRoot.forget()
  polls.stale(roots)
  part.whole(roots)
  return true
}

/** @internal What the number of a placement held in `state` names: its roots, those of them a
 *  capture draws, and their ranks (`rankOfRoot`). */
export function lookupsOf(state: PlacementState, rankOfRoot: ReturnType<typeof createRanker>) {
  const rootsOf = (id: number): readonly ImprintRoot[] => state.ids.get(id)?.roots ?? []
  return {
    /** The roots the placement `id` stands for, as the list was last read: the roots of its mesh at its world, one for
     *  each primitive the mesh has, so that a ray that met any primitive finds the imprints. None for a number that names none. */
    rootsOf,
    /** Those of them a capture draws. */
    shownRootsOf: (id: number) => shownRoots(rootsOf(id)),
    /**
     * The ranks, in the cut's tables, the roots of placement `id` stand as, in `roots` — the list the
     * placements follow (`cacheRootsOf`): a root of the cut is its place in the list, a stand-in for an
     * HLOD actor (`TrackedRoot.standsFor`) the actor's root. One for each primitive of its mesh
     * that is shown, so that a capture draws them all; none for a number that names none.
     */
    ranksOf: (id: number, roots: readonly TrackedRoot[]) =>
      distinctRanks(shownRoots(rootsOf(id)), roots, rankOfRoot),
  }
}

/** The meshes' imprints are `imprints` from the next sync on, which reads the roots again as a whole: a
 *  placement that keeps its imprints stays as it stands, pages and all. */
function setImprints(state: PlacementState, imprints: readonly MeshImprints[]) {
  Object.assign(state, imprintsByMesh(imprints))
  state.stale = true
}

/** The placements of the scene whose meshes' imprints are `imprints`. */
export function createImprintPlacements(imprints: readonly MeshImprints[]) {
  const state = emptyPlacementState(imprints)
  const reading = createReading()
  const rankOfRoot = createRanker()
  const pollAll = createPollAll(state)
  const polls = createPolls(state, reading, rankOfRoot, pollAll, createHeldList(state, rankOfRoot))
  const reread = createReread(state)
  state.told = createToldIndex<Held>(state.ids)
  const part = createPartRead(state, (root) => imprintsOf(state, root), reread, polls, rankOfRoot)
  const syncing = { state, reading, polls, rankOfRoot, reread, part }

  return joined(
    {
      /** How many placements are held. */
      get count() {
        return state.held.size
      },
      /** How many the last sync polled: none where nothing a poll reads moved, the placements the writes named where
       *  the roots alone did, all of them otherwise. */
      get polled() {
        return state.polled
      },
      /** Moves when the placements the cache holds or the roots they stand for may have changed: a
       *  placement that only moved leaves it. */
      get version() {
        return state.version
      },
      /** How many nodes the share numbers are held by (`holdShare`): what its tests read.
       *  @internal */
      get shareNodes() {
        return nodesIn(state.shares)
      },
      /**
       * Brings the cache's placements level with `roots` — the cut's, the HLOD cells' stand-ins joined to
       * them while the cut draws the cells' actors (`MeshFieldScene.roots`) —; `epoch` changes when the
       * scene changed shape; `channelsOfRank` gives the mask of the light groups of the object of the cut's root of a
       * rank (`ranksOf`), and `channelsRevision` a count that moves whenever one of those masks may have; `runtimeImprints` says
       * whether the run-time primitives get imprints made from their boxes (`runtimeMeshImprints`). A sync where nothing a poll
       * reads moved walks no placement (`createReading`); one where only roots were written, the placements those
       * writes name, as long as they are few enough for that to pay (`createPolls`).
       */
      sync(
        cache: SurfaceAtlas,
        roots: readonly TrackedRoot[],
        epoch: number,
        channelsOfRank: (rank: number) => number,
        runtimeImprints: boolean,
        channelsRevision: number,
        holds: (surface: object) => boolean = NONE_HELD,
      ) {
        state.holds = holds
        const reread = relist(syncing, cache, roots, epoch, runtimeImprints)
        polls.due(cache, channelsOfRank, reread, channelsRevision)
      },
      setImprints(imprints: readonly MeshImprints[]) {
        setImprints(state, imprints)
        part.forget()
      },
      /** Stops hearing the surfaces' writes: these placements are gone. */
      dispose: reading.dispose,
    },
    lookupsOf(state, rankOfRoot),
  )
}

/** The surface atlas's placements of a scene (`createImprintPlacements`). */
export type ImprintPlacements = ReturnType<typeof createImprintPlacements>
