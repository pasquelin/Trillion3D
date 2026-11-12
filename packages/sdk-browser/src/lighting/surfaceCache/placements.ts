import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { DEFAULT_LIGHTING_CHANNELS_MASK } from '../../../../sdk-core/src/contracts/lightingChannelsAbi.ts'
import type { MeshCards } from '../../../../sdk-core/src/lighting/meshCardsFile.ts'
import { meshCardsFromBounds } from '../../../../sdk-core/src/lighting/surfaceCache/boundsCards.ts'
import {
  invalidatePlacement,
  removePlacement,
  setPlacement,
} from '../../../../sdk-core/src/lighting/surfaceCache/placements.ts'
import type { SurfaceCache } from '../../../../sdk-core/src/lighting/surfaceCache/state.ts'
import { cardRootVisible, keyAt, keyOf } from '../distanceField/objectTable.ts'
import { hardwareRayTracing } from '../rays/hardwareRayTracing.ts'
import { rootsRevision, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { createWrittenItems } from '../../geometry/selection/writtenItems.ts'
import { surfaceJournals } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { VisMaterial } from '../../visibility/materialType.ts'
import { surfaceEmitsLight } from '../../materials/surface/surfaceEmission.ts'
import type { TrackedRoot } from '../distanceField/objectTracker.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/**
 * THE PLACEMENTS THE SURFACE CACHE FOLLOWS, kept level with the cut's roots: a root whose mesh keeps
 * cards is a placement of them (the roots that place the same mesh at the same world — one for each
 * primitive of a mesh — are one), and the HLOD cells' cards are placed by the stand-ins the cells'
 * fields are (`../distanceField/hlodObjects.ts`), the very roots the distance fields' scene placed
 * (`MeshFieldScene.roots`), while the cut draws their actors. A placement is told to the cache
 * (`setPlacement`) when it appears, moves or is shown again, and forgotten (`removePlacement`) when
 * its root is gone or hidden; one whose material was written since is told again what it wears and
 * invalidated, its pages captured again. Each placement has a number — a small whole number, kept
 * while it stands — that names it to the tables and to the raster of the cards; it is held under the
 * key of the world it stands at now (`keyOf`, the distance fields' too), so a placement that moved is
 * the same one when the roots are read again as a whole.
 *
 * The roots are read as they are, never changed. The whole table is walked again only when the roots'
 * list changed shape; an image otherwise polls the placements it holds, and only when what a poll reads
 * may have moved: a root (`rootsRevision`), a surface they wear (`surfaceJournals`), an object's lighting
 * channels (`rootOffsets.channelsRevision`) or how the rays are traced (`hardwareRayTracing`).
 */

/** The roots the cache's placements follow, and the reflections' hit table ranks (`hitInstances.ts`): the
 *  ones the distance fields' scene placed, the HLOD cells' stand-ins among them, else the cut's. The one
 *  spelling of that list. */
export const cacheRootsOf = (rt: Pick<WebgpuPagesRuntime, 'distanceFields' | 'layout'>) =>
  rt.distanceFields?.scene.meshes.roots ?? rt.layout.selectionRoots

/** What the placements read of a root beyond what the distance fields' tracker does: the surface
 *  it wears, which says how it is captured. */
export interface CardRoot extends TrackedRoot {
  /** Whether its primitive was cut at run time (`ClusterRoot.runtime`): it has no compiled cards, and its box, `localBox`, makes them. */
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
 *  one mesh at one world, its root among them), the cards of its mesh and what it was last told as. */
interface Held {
  readonly id: number
  root: CardRoot
  roots: readonly CardRoot[]
  readonly cards: MeshCards
  /** The world it was last told at: what it is held under there (`keyAt`) is spelled when asked
   *  — only a whole read of the roots asks, and a placement that moves is told each frame —, by
   *  `resync`, never by an accessor, which would make every entry a dictionary. */
  readonly world: Float64Array
  /** The rank of its root in the list last read (`createRanker`). */
  rank: number
  version: number
  live: boolean
  /** Whether the cache followed it when it was last told: not one too small for a card (`setPlacement`). */
  followed: boolean
  surfaceVersion: number
  shown: number
  channels: number
}

/** The matrix of `root`, by column. */
const worldOf = (root: CardRoot) => root.world.elements

/** What the placements of a scene keep between two syncs. */
interface PlacementState {
  /** The placements the last sync polled. */
  polled: number
  byMesh: Map<MeshCards['mesh'], MeshCards>
  byCell: Map<MeshCards['mesh'], MeshCards>
  held: Set<Held>
  ids: Map<number, Held>
  free: number[]
  /** The share numbers by mesh (`shareOf`), and how many were given. */
  shares: Map<MeshCards['mesh'], ShareNode>
  shareCount: number
  surfaces: WeakMap<object, number>
  surfaceCount: number
  /** The cards made from the box of each run-time primitive, by that box (shared by all its placements), and whether the setting
   *  `runtimeMeshCards` asks for them as the roots were last read. */
  fromBounds: WeakMap<Float64Array, MeshCards>
  runtimeCount: number
  runtimeCards: boolean
  nextId: number
  /** Moves when the placements the cache holds or the roots they stand for may have changed. */
  version: number
}

/** A number for each surface met, from 0. */
function surfaceId(state: PlacementState, surface: object) {
  const known = state.surfaces.get(surface)
  if (known !== undefined) return known
  state.surfaces.set(surface, state.surfaceCount)
  return state.surfaceCount++
}

/** The cards a root places: those made from the box of a run-time primitive where the setting asks, else its mesh's, or its cell's. */
function cardsOf(state: PlacementState, root: CardRoot) {
  if (root.runtime) return state.runtimeCards ? boundsCardsOf(state, root) : undefined
  return root.field
    ? state.byCell.get(root.field.mesh)
    : root.mesh === undefined
      ? undefined
      : state.byMesh.get(root.mesh)
}

/** The cards of a run-time primitive, made once from its box: its own number, below zero where no compiled mesh's is. */
function boundsCardsOf(state: PlacementState, root: CardRoot) {
  const box = root.localBox
  if (!box) return undefined
  let cards = state.fromBounds.get(box)
  if (!cards)
    state.fromBounds.set(box, (cards = meshCardsFromBounds(-1 - state.runtimeCount++, box)))
  return cards
}

/** The ones of `roots` a capture draws. */
const shownRoots = (roots: readonly CardRoot[]) =>
  roots.filter((root) => cardRootVisible(root, hardwareRayTracing()))

/** A number that names which of `roots` are shown, 0 for none of them. */
function shownOf(roots: readonly CardRoot[], hardware: boolean) {
  let shown = 0
  for (let at = 0; at < roots.length; at++)
    if (cardRootVisible(roots[at], hardware)) shown ^= Math.imul(at + 1, 0x9e3779b1)
  return shown
}

/** A sum that moves when a surface `roots` wear is written. */
function surfacesVersion(roots: readonly CardRoot[]) {
  let version = 0
  for (let at = 0; at < roots.length; at++) version += roots[at].worn?.surface.version ?? 0
  return version
}

/** The share numbers of the placements of a mesh by the surfaces its shown primitives wear, in their order: a node a
 *  surface (`surfaceId`), each holding the number of the list that ends there, -1 before one is given. */
interface ShareNode {
  id: number
  readonly next: Map<number, ShareNode>
}

const shareNode = (): ShareNode => ({ id: -1, next: new Map() })

/** The number the placements of one mesh whose shown primitives — those of `roots` a capture draws, `hardware` how
 *  the rays are traced — wear the same surfaces share: theirs may copy one another. Numbers are given in the order
 *  the lists are met; none (-1) for a cell's cards or a primitive that wears no surface. */
function shareOf(
  state: PlacementState,
  cardsOfMesh: MeshCards,
  roots: readonly CardRoot[],
  hardware: boolean,
) {
  if (cardsOfMesh.hlodCell) return -1
  for (let at = 0; at < roots.length; at++)
    if (cardRootVisible(roots[at], hardware) && !roots[at].worn) return -1
  let node = state.shares.get(cardsOfMesh.mesh)
  if (!node) state.shares.set(cardsOfMesh.mesh, (node = shareNode()))
  for (let at = 0; at < roots.length; at++) {
    if (!cardRootVisible(roots[at], hardware)) continue
    const surface = surfaceId(state, roots[at].worn!.surface)
    let next = node.next.get(surface)
    if (!next) node.next.set(surface, (next = shareNode()))
    node = next
  }
  if (node.id < 0) node.id = state.shareCount++
  return node.id
}

/** Whether a shown primitive of `roots` lights the scene by what it wears (`surfaceEmitsLight`). */
function emitsLight(roots: readonly CardRoot[], hardware: boolean) {
  for (let at = 0; at < roots.length; at++) {
    const { worn } = roots[at]
    if (cardRootVisible(roots[at], hardware) && worn && surfaceEmitsLight(worn.surface)) return true
  }
  return false
}

/** Whether a shown primitive of `roots` is opaque or masked: it wears no surface, or one that is not transparent. */
function opaqueOrMasked(roots: readonly CardRoot[], hardware: boolean) {
  for (let at = 0; at < roots.length; at++)
    if (cardRootVisible(roots[at], hardware) && !roots[at].worn?.surface.transparent) return true
  return false
}

/** No world: what `TOLD` holds between two tells, so that it keeps no root's. */
const NO_WORLD: ArrayLike<number> = []

/** What `tell` tells the cache, written again for each placement told: the cache keeps none of it. */
const TOLD = {
  world: NO_WORLD,
  cards: undefined as unknown as MeshCards,
  shareId: -1,
  emissive: false,
  opaqueOrMasked: true,
  lightingChannels: DEFAULT_LIGHTING_CHANNELS_MASK,
}

/** Tells the cache the placement `entry` stands as its roots have it now: what its shown primitives wear, under
 *  `hardware` tracing. The placements the cache holds changed where it comes, or where the cache follows it now and
 *  did not, or no more — grown or shrunk past a card's least face, lit or put out. */
function tell(
  state: PlacementState,
  cache: SurfaceCache,
  entry: Held,
  channels: number,
  hardware: boolean,
) {
  const world = worldOf(entry.root)
  TOLD.world = world
  TOLD.cards = entry.cards
  TOLD.shareId = shareOf(state, entry.cards, entry.roots, hardware)
  TOLD.emissive = emitsLight(entry.roots, hardware)
  TOLD.opaqueOrMasked = opaqueOrMasked(entry.roots, hardware)
  TOLD.lightingChannels = channels
  const followed = setPlacement(cache, entry.id, TOLD)
  if (!entry.live || followed !== entry.followed) state.version++
  entry.followed = followed
  TOLD.world = NO_WORLD
  entry.channels = channels
  entry.version = entry.root.worldAt ?? 0
  entry.world.set(world)
  entry.live = true
}

function release(state: PlacementState, cache: SurfaceCache, entry: Held) {
  removePlacement(cache, entry.id)
  state.held.delete(entry)
  state.ids.delete(entry.id)
  state.free.push(entry.id)
}

/** Reads the roots again as a whole: the placements gone forgotten, the new ones told. */
function resync(state: PlacementState, cache: SurfaceCache, roots: readonly CardRoot[]) {
  state.version++
  const wanted = new Map<string, { root: CardRoot; cards: MeshCards; roots: CardRoot[] }>()
  for (const root of roots) {
    const own = cardsOf(state, root)
    if (!own) continue
    const key = keyOf(own, root)
    const same = wanted.get(key)
    if (same) same.roots.push(root)
    else wanted.set(key, { root, cards: own, roots: [root] })
  }
  for (const entry of [...state.held]) {
    const key = keyAt(entry.cards, entry.root, entry.world)
    const same = wanted.get(key)
    if (!same || same.cards !== entry.cards) release(state, cache, entry)
    else {
      entry.root = same.root
      entry.roots = same.roots
      // What it is told comes of all its roots: told again.
      entry.version = NaN
      wanted.delete(key)
    }
  }
  for (const { root, cards: own, roots: sharing } of wanted.values()) {
    const id = state.free.pop() ?? state.nextId++
    const entry: Held = {
      id,
      root,
      roots: sharing,
      cards: own,
      world: Float64Array.from(worldOf(root)),
      rank: -1,
      version: NaN,
      live: false,
      followed: false,
      surfaceVersion: surfacesVersion(sharing),
      shown: shownOf(sharing, hardwareRayTracing()),
      channels: DEFAULT_LIGHTING_CHANNELS_MASK,
    }
    state.held.add(entry)
    state.ids.set(id, entry)
  }
}

/** Brings the placement `entry` to the state of its roots: moved, shown or hidden, its object's
 *  lighting channels changed (`channelsOf`, by the placement), its material written — told again what
 *  it wears, which a write in place may change (its emission, its alpha mode), and its pages captured
 *  again. A placement none of whose roots was written since it was last brought there, its channels,
 *  the rays and the surfaces as they were, is left as it is. */
function pollEntry(
  state: PlacementState,
  cache: SurfaceCache,
  entry: Held,
  hardware: boolean,
  channelsOf: (rank: number) => number,
) {
  const shown = shownOf(entry.roots, hardware)
  if (!shown) {
    if (entry.live) {
      removePlacement(cache, entry.id)
      entry.live = false
      state.version++
    }
    return
  }
  const version = entry.root.worldAt ?? 0
  const channels = channelsOf(entry.rank)
  const surfaceVersion = surfacesVersion(entry.roots)
  const worn = surfaceVersion !== entry.surfaceVersion || shown !== entry.shown
  if (worn || !entry.live || version !== entry.version || channels !== entry.channels)
    tell(state, cache, entry, channels, hardware)
  if (!worn) return
  entry.surfaceVersion = surfaceVersion
  entry.shown = shown
  invalidatePlacement(cache, entry.id)
}

/** Brings each placement held to the state of its roots (`pollEntry`). */
function poll(state: PlacementState, cache: SurfaceCache, channelsOf: (rank: number) => number) {
  const hardware = hardwareRayTracing()
  for (const entry of state.held) pollEntry(state, cache, entry, hardware, channelsOf)
  state.polled = state.held.size
}

/**
 * The polls of the placements `reading` finds due: none, those the root writes since the last
 * poll name alone, in the order a poll of them all takes (`createWrittenItems`), or all of them.
 * Each placement reads every root of its mesh at its world, a stand-in the world root it stands
 * for (`createRanker`). The placements held are listed again, in that order, after a whole read of
 * the roots (`stale`), the only one that adds or forgets one.
 */
function createPolls(
  state: PlacementState,
  reading: ReturnType<typeof createReading>,
  rankOfRoot: ReturnType<typeof createRanker>,
) {
  const written = createWrittenItems()
  let entries: Held[] = [],
    roots: readonly TrackedRoot[] = []
  const owners = (visit: (item: number, owner: number) => void) => {
    for (let at = 0; at < entries.length; at++)
      for (const root of entries[at].roots) visit(at, rankOfRoot(root, roots))
  }
  /** Polls the placements the writes since the last poll name; false where too many, or one
   *  naming no root, leave the poll of them all due. */
  const pollWritten = (cache: SurfaceCache, channelsOf: (rank: number) => number) => {
    if (!written.take(entries.length, owners, reading.since(), reading.seen.roots, writtenRank))
      return false
    const hardware = hardwareRayTracing(),
      { list, count } = written.listed
    for (let k = 0; k < count; k++) pollEntry(state, cache, entries[list[k]], hardware, channelsOf)
    state.polled = count
    return true
  }
  return {
    /** The placements were read as a whole from `list`: listed again at the next poll. */
    stale(list: readonly TrackedRoot[]) {
      roots = list
      entries = [...state.held]
      written.forget()
    },
    /** Polls what is due — `reread`: the list was read again —, then holds it polled at
     *  `channelsRevision`. */
    due(
      cache: SurfaceCache,
      channelsOf: (rank: number) => number,
      reread: boolean,
      channelsRevision: number,
    ) {
      state.polled = 0
      const due = reading.due(reread, channelsRevision)
      if (due === POLL_NONE) return
      if (due === POLL_ALL || !pollWritten(cache, channelsOf)) poll(state, cache, channelsOf)
      reading.polled(channelsRevision)
    },
  }
}

/** The rank, in the cut's tables, each root of a list stands as: kept for the list it was last asked of. */
function createRanker() {
  /** The rank of each root of the list the ranks were last asked of, in the cut's tables. */
  const ranks = new Map<TrackedRoot, number>()
  let ranked: readonly TrackedRoot[] | undefined
  let rankedCount = -1
  /** The rank, in the cut's tables, `root` of `roots` stands as, -1 for a root that is none of them. */
  return (root: TrackedRoot | undefined, roots: readonly TrackedRoot[]) => {
    if (ranked !== roots || rankedCount !== roots.length) {
      ranks.clear()
      roots.forEach((each, rank) => ranks.set(each, each.standsFor ?? rank))
      ranked = roots
      rankedCount = roots.length
    }
    return (root && ranks.get(root)) ?? -1
  }
}

/** No placement held, for the meshes whose cards are `cards`. */
function emptyPlacementState(cards: readonly MeshCards[]): PlacementState {
  return {
    polled: 0,
    byMesh: new Map(cards.filter((c) => !c.hlodCell).map((c) => [c.mesh, c])),
    byCell: new Map(cards.filter((c) => c.hlodCell).map((c) => [c.mesh, c])),
    held: new Set<Held>(),
    ids: new Map<number, Held>(),
    free: [],
    shares: new Map(),
    shareCount: 0,
    surfaces: new WeakMap<object, number>(),
    surfaceCount: 0,
    fromBounds: new WeakMap(),
    runtimeCount: 0,
    runtimeCards: false,
    nextId: 0,
    version: 0,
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

/** What a sync polls: no placement, those of the roots written since the last poll, or all. */
const POLL_NONE = 0,
  POLL_WRITTEN = 1,
  POLL_ALL = 2

/**
 * What the placements last read, so that a sync does again only what may have changed: the roots' list, read as a
 * whole when it is another (`changed`), and the poll of the placements held, due when what it reads moved since
 * (`due`, then `polled`): the roots' worlds, flags and marks (`rootsRevision`), their objects' lighting channels (the
 * caller's count), how the rays are traced (`hardwareRayTracing`), and the surfaces they wear, by the journal of
 * their writes (`surfaceJournals`, opened at the first sync and closed by `dispose`). Where only roots were
 * written, the writes from `since` to `seen.roots`, less one, name the placements to poll.
 */
function createReading() {
  let list: readonly TrackedRoot[] | undefined
  let count = -1
  let shape = NaN
  const polled = { roots: NaN, channels: NaN, hardware: false }
  const seen = { roots: NaN, hardware: false }
  let written: Set<PageSurface> | undefined
  return {
    seen,
    /** The roots' revision the last poll was done at. */
    since: () => polled.roots,
    /** Whether `roots` at `epoch` is another list than the one last read; it is the one read from now. */
    changed(roots: readonly TrackedRoot[], epoch: number) {
      if (roots === list && roots.length === count && epoch === shape) return false
      list = roots
      count = roots.length
      shape = epoch
      return true
    },
    /** What must be polled: all where `reread`, the list was read again, or where the surfaces, the
     *  channels or the rays moved; the placements of the roots written alone where only they moved. */
    due(reread: boolean, channels: number) {
      written ??= surfaceJournals.open()
      seen.roots = rootsRevision()
      seen.hardware = hardwareRayTracing()
      if (
        reread ||
        written.size > 0 ||
        channels !== polled.channels ||
        seen.hardware !== polled.hardware
      )
        return POLL_ALL
      return seen.roots !== polled.roots ? POLL_WRITTEN : POLL_NONE
    },
    /** The poll `due` asked for is done, at `channels`: read only then, so a poll that throws is taken again. */
    polled(channels: number) {
      written?.clear()
      polled.roots = seen.roots
      polled.channels = channels
      polled.hardware = seen.hardware
    },
    dispose() {
      if (written) surfaceJournals.close(written)
      written = undefined
    },
  }
}

/** What the number of a placement held in `state` names: its roots, those of them a capture draws, and their ranks
 *  (`rankOfRoot`). */
function lookupsOf(state: PlacementState, rankOfRoot: ReturnType<typeof createRanker>) {
  const rootsOf = (id: number): readonly CardRoot[] => state.ids.get(id)?.roots ?? []
  return {
    /** The roots the placement `id` stands for, as the list was last read: the roots of its mesh at its world, one for
     *  each primitive the mesh has, so that a ray that met any primitive finds the cards. None for a number that names none. */
    rootsOf,
    /** Those of them a capture draws. */
    shownRootsOf: (id: number) => shownRoots(rootsOf(id)),
    /**
     * The ranks, in the cut's tables, the roots of placement `id` stand as, in `roots` — the list the
     * placements follow (`cacheRootsOf`): a root of the cut is its place in the list, a stand-in for an
     * actor of the world DAG (`TrackedRoot.standsFor`) the world DAG's. One for each primitive of its mesh
     * that is shown, so that a capture draws them all; none for a number that names none.
     */
    ranksOf: (id: number, roots: readonly TrackedRoot[]) =>
      distinctRanks(shownRoots(rootsOf(id)), roots, rankOfRoot),
  }
}

/** The placements of the scene whose meshes' cards are `cards`. */
export function createCardPlacements(cards: readonly MeshCards[]) {
  const state = emptyPlacementState(cards)
  const reading = createReading()
  const rankOfRoot = createRanker()
  const polls = createPolls(state, reading, rankOfRoot)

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
      /**
       * Brings the cache's placements level with `roots` — the cut's, the HLOD cells' stand-ins joined to
       * them while the cut draws the cells' actors (`MeshFieldScene.roots`) —; `epoch` changes when the
       * scene changed shape; `channelsOfRank` gives the mask of the lighting channels of the object of the cut's root of a
       * rank (`ranksOf`), and `channelsRevision` a count that moves whenever one of those masks may have; `runtimeCards` says
       * whether the run-time primitives get cards made from their boxes (`runtimeMeshCards`). A sync where nothing a poll
       * reads moved walks no placement (`createReading`); one where only roots were written, the placements those
       * writes name, as long as they are few enough for that to pay (`createPolls`).
       */
      sync(
        cache: SurfaceCache,
        roots: readonly TrackedRoot[],
        epoch: number,
        channelsOfRank: (rank: number) => number,
        runtimeCards: boolean,
        channelsRevision: number,
      ) {
        const reread = reading.changed(roots, epoch) || runtimeCards !== state.runtimeCards
        if (reread) {
          state.runtimeCards = runtimeCards
          resync(state, cache, roots)
          for (const entry of state.held) entry.rank = rankOfRoot(entry.root, roots)
          polls.stale(roots)
        }
        polls.due(cache, channelsOfRank, reread, channelsRevision)
      },
      /** Stops hearing the surfaces' writes: these placements are gone. */
      dispose: reading.dispose,
    },
    lookupsOf(state, rankOfRoot),
  )
}

/** The surface cache's placements of a scene (`createCardPlacements`). */
export type CardPlacements = ReturnType<typeof createCardPlacements>
