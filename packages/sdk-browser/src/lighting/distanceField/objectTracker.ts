import { sharedHead } from './joinedRoots.ts'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { fieldTreeOf } from '../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { AtlasState } from './atlasState.ts'
import {
  createObjectTable,
  flagsLevel,
  ownerOf,
  ownersOf,
  removeObject,
  updateObject,
  type ObjectTable,
  type TrackedRoot,
} from './objectTable.ts'
import {
  addListed,
  claimCame,
  handOver,
  idleRank,
  placeRoots,
  shed,
  rootsToPlace,
  takeOut,
  type Landed,
  type Placing,
  type RootsRead,
} from './rootsJoined.ts'
import { frameTakes } from './objectTakes.ts'
import { add, createLandings, empty, noRoots, type Landings, type Roots } from './landings.ts'
import {
  beginRead,
  createPlacedIndex,
  endRead,
  firstRank,
  listPlaced,
  otherRanks,
  placedAt,
} from './placedIndex.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'

export { CACHE_FULL, CACHE_STATIC, type ModifiedBoxes, type TrackedRoot } from './objectTable.ts'

/**
 * THE PLACEMENTS OF THE SCENE THAT HAVE A DISTANCE FIELD, kept level with the cut's roots. The
 * tracker reads the roots as they are — the rows their owners write, the worlds the engine moves —,
 * never changing them: a root whose mesh has a field is a placement of each of its tiles (a long
 * mesh's field is several, each of a sub-box of its box; the roots that place the same mesh at the
 * same world, one for each primitive of a mesh, are one for each tile), and a placement is added,
 * updated or removed as its root appears, moves, is shown or hidden, starts or stops moving, or is
 * gone. A placement is added to the atlas's meshes (`AtlasState.reference`), a mesh freed when its
 * last placement is gone. An HLOD actor's root places no mesh: the HLOD cells' fields are placed by
 * stand-ins for it (`hlodObjects.ts`), while the cut draws their actors.
 *
 * Each change names the region of the world it changed, for the global field to composite again
 * (`takeModified`): the box of the placement added or removed; of one that moved, the box that
 * holds both its places if they are near, else both; of one that began or stopped moving, its box
 * in both kinds of cache; of one whose instance changed — its rank among the roots, which the field's
 * object grid names it by (`gridInstance`) —, its box. A world or a box that is not exactly the one the
 * record last took names its regions, however small the change; a root written again unchanged names
 * none. A placement larger than the radius the scene allows, or with a scale under 0.0001, is left
 * out.
 */

/** The field a root cut at run time has, none while it is being built or where it gets none (`runtime/runtimeFields.ts`). */
export type RuntimeField = (root: TrackedRoot) => MeshField | undefined

/** The run-time fields' builds as the tracker follows them (`runtime/runtimeFields.ts`): a number
 *  that moves each time one ends, and the trees whose builds ended since a number read, none where
 *  they are no longer held — the tracker then reads the roots again as a whole —; `readTo` tells
 *  that a whole read placed what had ended up to a number: those trees are let go, where they would
 *  be held, their meshes with them, till the next landing a poll reads. */
export interface EndedFields {
  readonly version: number
  endedSince(since: number): readonly RayTracingTree[] | undefined
  readTo(version: number): void
}

/** Where `ask` hands a root's fields: nowhere, the asking alone starts a build. */
const NOWHERE = () => undefined

/** Hands `place` each field the tracker places `root`, at rank `rank`, as: the fields of its mesh,
 *  its tiles in the file's order, or the one it stands in for; for a root cut at run time, the one
 *  built for it, none where it has none — `awaiting` then hears it, where a field may come. */
function wantedOf(
  fields: ReadonlyMap<number, readonly MeshField[]>,
  runtime: RuntimeField | undefined,
  root: TrackedRoot,
  rank: number,
  place: (rank: number, field: MeshField) => void,
  awaiting?: (rank: number, root: TrackedRoot, tree: RayTracingTree) => void,
) {
  if (root.field) place(rank, root.field)
  else if (root.runtime) {
    const built = runtime?.(root)
    if (built) place(rank, built)
    else if (runtime) {
      // A field may come only for a tree that does not deform (`fieldTreeOf`).
      const tree = fieldTreeOf(root.rayTracing)
      if (tree) awaiting?.(rank, root, tree)
    }
  } else {
    const tiles = root.mesh === undefined ? undefined : fields.get(root.mesh)
    if (tiles) for (let tile = 0; tile < tiles.length; tile++) place(rank, tiles[tile])
  }
}

/** The ranks of `ranks` from `from` on let go; an empty set is left as it is: clearing one makes it a new table. */
function letGoFrom(ranks: Set<number>, from: number) {
  if (!ranks.size) return
  if (from) {
    for (const rank of ranks) if (rank >= from) ranks.delete(rank)
  } else ranks.clear()
}

/** Reads the roots again from rank `from` on — 0: as a whole —, `listRoot` listing in `index` the fields each is
 *  placed as: the placements of those ranks gone removed, the new ones added, those of the roots `landed` as a landing's
 *  are. No placement stands for a root before `from` and one after: those are stand-ins (`joinedRoots.ts`). */
function resync(placing: Placing, read: RootsRead, landed: Landed, from = 0) {
  const { table, index, listRoot } = placing,
    { roots, moving, maxRadius } = read
  letGoFrom(table.idle, from)
  letGoFrom(table.strayed, from)
  beginRead(index, roots)
  try {
    for (let rank = from; rank < roots.length; rank++) {
      const root = roots[rank]
      // A generation a class move replaced: its live one, at the same world, places it.
      if (!root.retired) listRoot(root, rank)
      else idleRank(table.idle, rank, root)
    }
    const { objects } = table
    for (let at = objects.length - 1; at >= 0; at--) {
      const entry = objects[at]
      if (entry.rank < from) continue
      const same = placedAt(index, entry.field, entry.root, entry.world)
      if (same < 0 || index.placed[same] !== entry.field) removeObject(table, at, roots)
      else {
        const rank = firstRank(index, same)
        entry.root = roots[rank]
        entry.others = otherRanks(index, same, entry.others)
        index.claimed[same] = 1
        if (!updateObject(table, entry, at, rank, moving(rank), maxRadius, roots))
          takeOut(table, at, roots)
      }
    }
    for (let listed = 0; listed < index.count; listed++)
      if (!index.claimed[listed]) addListed(placing, listed, read, landed)
  } finally {
    endRead(index)
  }
}

/** The roots of one tree a whole read found awaiting its field, each of which its rank must still hold
 *  for the field to be placed without a whole read; `whole`, the whole read that found them. Written
 *  over by the next read that finds the tree awaited, never made again. */
type AwaitedTree = Roots & { whole: number }

/** The roots whole reads found awaiting their run-time field, by tree, those of the last read
 *  (`whole`) alone standing; `read` false while that read did not end: what it holds is not all.
 *  A tree no read finds awaited any more is let go at the next whole read. */
interface Awaited {
  readonly byTree: Map<RayTracingTree, AwaitedTree>
  whole: number
  read: boolean
  /** Hears `root`, at `rank`, found awaiting `tree`'s field by the whole read going (`wantedOf`). */
  readonly hear: (rank: number, root: TrackedRoot, tree: RayTracingTree) => void
  /** Lets `tree` go, its roots with it, where the last whole read did not find it awaited. */
  readonly stale: (held: AwaitedTree, tree: RayTracingTree) => void
}

/** No root awaited yet; its steps made once, with it. */
function createAwaited() {
  const awaited: Awaited = {
    byTree: new Map(),
    whole: 0,
    read: false,
    hear(rank, root, tree) {
      let held = awaited.byTree.get(tree)
      if (!held) {
        held = { ...noRoots(), whole: awaited.whole }
        awaited.byTree.set(tree, held)
      } else if (held.whole !== awaited.whole) {
        held.whole = awaited.whole
        empty(held)
      }
      add(held, rank, root)
    },
    stale(held, tree) {
      if (held.whole !== awaited.whole) awaited.byTree.delete(tree)
    },
  }
  return awaited
}

/** The ranks of the roots a landing hears, `endedCount` of them, ascending: grown, never made
 *  again for each landing. */
let endedRanks = new Int32Array(64)
let endedCount = 0

/** `tree`'s roots awaiting its field at the last whole read of `awaited`, none where it found none. */
function awaitedOf(awaited: Awaited, tree: RayTracingTree) {
  const held = awaited.byTree.get(tree)
  return held && held.whole === awaited.whole && held.count ? held : undefined
}

/** `landings` hears the roots that the last whole read found awaiting the trees `ended` (`Awaited`), in the order of their
 *  ranks: those trees await no more. False, nothing heard, where that read did not end or a rank holds another root than
 *  the one it read. */
function hearEnded(
  awaited: Awaited,
  ended: readonly RayTracingTree[],
  roots: readonly TrackedRoot[],
  landings: Landings,
  idle: Set<number>,
) {
  if (!awaited.read) return false
  for (let at = 0; at < ended.length; at++) {
    const held = awaitedOf(awaited, ended[at])
    if (held)
      for (let k = 0; k < held.count; k++) if (roots[held.ranks[k]] !== held.roots[k]) return false
  }
  endedCount = 0
  for (let at = 0; at < ended.length; at++) {
    const held = awaitedOf(awaited, ended[at])
    if (!held) continue
    endedRanks = resized(endedRanks, endedCount + held.count)
    endedRanks.set(held.ranks.subarray(0, held.count), endedCount)
    endedCount += held.count
    empty(held)
  }
  if (!endedCount) return true
  if (ended.length > 1) endedRanks.subarray(0, endedCount).sort()
  for (let at = 0; at < endedCount; at++) {
    const rank = endedRanks[at]
    if (!roots[rank].retired) landings.hear(rank, roots[rank])
    else idleRank(idle, rank, roots[rank])
  }
  landings.heard()
  return true
}

/**
 * Places the next part of the roots whose field landed (`landings.ts`), or all of them (`all`): they are listed in `index`, in the
 * order of their ranks, and each placement listed is added — what a whole read of the roots does at
 * that sync, every other placement level with its root (a poll found it so), and no placement held
 * placing a field just built. False, nothing changed, where a rank holds another root than the one heard, or one retired since:
 * the roots are then read again as a whole. Its work
 * follows the placements of that part, never the roots nor the placements held.
 */
function placeEnded(placing: Placing, landings: Landings, read: RootsRead, all: boolean) {
  const { table, index, listRoot } = placing,
    { roots } = read
  if (!landings.waiting) return true
  beginRead(index, roots)
  try {
    if (!landings.take(roots, all, listRoot)) return false
    if (table.came.length) claimCame(placing, read)
    for (let listed = 0; listed < index.count; listed++)
      if (!index.claimed[listed]) addListed(placing, listed, read, true)
  } finally {
    endRead(index)
  }
  return true
}

/** Polls placement `at`: false where its root is no longer the one that made it. One a class move
 *  retired, or let go, is placed by the root drawn now where it stands, or taken out (`handOver`).
 *  A removal takes the last placement in its place, which a walk from last to first has polled
 *  already. */
function pollAt(table: ObjectTable, at: number, read: RootsRead) {
  const { roots, moving, maxRadius } = read
  const entry = table.objects[at]
  const root = roots[entry.rank]
  if (root !== entry.root) return false
  if (root.retired) return (handOver(table, entry, at, read), true)
  if (entry.others) shed(table, entry, at, read)
  const mv = moving(entry.rank)
  if (
    (root.worldAt ?? 0) === entry.version &&
    flagsLevel(table, root, entry, roots) &&
    mv === entry.moving
  )
    return true
  if (!updateObject(table, entry, at, entry.rank, mv, maxRadius, roots)) takeOut(table, at, roots)
  return true
}

/** Polls the placements held, from last to first: false where a root is no longer the one that made
 *  it. */
function poll(table: ObjectTable, read: RootsRead) {
  for (let at = table.objects.length - 1; at >= 0; at--) if (!pollAt(table, at, read)) return false
  return true
}

/** `poll` of the `count` placements `ascending` lists alone, from last to first: those of the others
 *  are level, a poll would change nothing of them, and a walk that changes one moves only a placement
 *  it has passed. So what it does, it does in the order of a poll of them all. */
function pollListed(table: ObjectTable, ascending: Int32Array, count: number, read: RootsRead) {
  for (let k = count - 1; k >= 0; k--) if (!pollAt(table, ascending[k], read)) return false
  return true
}

/** The roots a walk of them last read, their count, the scene's `epoch`, the layout's `ranks` and the largest
 *  radius kept then: a walk at the same five reads nothing new. Written over, never made again. */
interface LastRead {
  roots: readonly TrackedRoot[] | undefined
  count: number
  epoch: number
  ranks: number
  maxRadius: number
}

const unread = (): LastRead => ({
  roots: undefined,
  count: -1,
  epoch: NaN,
  ranks: NaN,
  maxRadius: NaN,
})

/** Where `maxRadius` is another than `read` was at, it holds nothing any more: a root that stands still may be let in, or left
 *  out, so the next read is of them all. */
function heldAt(read: LastRead, maxRadius: number) {
  if (maxRadius !== read.maxRadius) Object.assign(read, unread(), { maxRadius })
}

/** Whether `roots` at `epoch` and `ranks` are other than `read` last held. */
const otherThan = (read: LastRead, roots: readonly TrackedRoot[], epoch: number, ranks: number) =>
  roots !== read.roots ||
  roots.length !== read.count ||
  epoch !== read.epoch ||
  ranks !== read.ranks

/** How many first roots `roots` shares with `read`, at the same `epoch` and `ranks`, its stand-ins alone being others
 *  (`sharedHead`); -1 where any root may be another. */
const headOf = (read: LastRead, roots: readonly TrackedRoot[], epoch: number, ranks: number) =>
  epoch === read.epoch && ranks === read.ranks ? sharedHead(read.roots, read.count, roots) : -1

/** Whether `roots` at `epoch` and `ranks` are the list `read` last held, roots added behind it. */
const grownSince = (read: LastRead, roots: readonly TrackedRoot[], epoch: number, ranks: number) =>
  roots === read.roots && roots.length > read.count && epoch === read.epoch && ranks === read.ranks
/** `read` holds `roots` at `epoch` and `ranks`. */
function hold(read: LastRead, roots: readonly TrackedRoot[], epoch: number, ranks: number) {
  read.roots = roots
  read.count = roots.length
  read.epoch = epoch
  read.ranks = ranks
}

/** Each placement of `objects` reads the roots that place it, a stand-in that of the world root it stands for
 *  (`ownersOf`): what `createWrittenItems` names their owners by, made once. */
const visitOwners =
  (objects: ObjectTable['objects'], read: Pick<RootsRead, 'roots'>) =>
  (visit: (item: number, owner: number) => void) => {
    for (let at = 0; at < objects.length; at++) {
      const entry = objects[at]
      if (!entry.others) visit(at, ownerOf(entry))
      else for (const owner of ownersOf(entry, read.roots)) visit(at, owner)
    }
  }

/** Whether the placements of `table` are level with `roots` by a poll since revision `from`: none
 *  where `to` is the same, those `written` lists where it can, else them all. */
function polledSince(
  table: ObjectTable,
  owners: ReturnType<typeof visitOwners>,
  from: number,
  to: number,
  writtenRank: ((write: number) => number) | undefined,
  read: RootsRead,
) {
  if (to === from) return true
  const { written } = table
  return written.take(table.objects.length, owners, from, to, writtenRank)
    ? pollListed(table, written.listed.list, written.listed.count, read)
    : poll(table, read)
}

/** How the tracker places the run-time fields that ended since a sync: `version` moves each time
 *  one ends, `place` places those since `since`, a part a sync or `all` at once (`placeEnded`), false where it cannot,
 *  `waiting` says whether a part is left to the next, and `read` lets go those up to a version a whole read placed
 *  (`EndedFields.readTo`). */
interface PlacesEnded {
  version(): number
  waiting(): boolean
  read(version: number): void
  place(since: number, read: RootsRead, all: boolean): boolean
}

/** Places the roots at `ranks`, `poll` bringing the placements held level (`placeRoots`): false where a whole read is due. */
type PlacesCame = (read: RootsRead, ranks: readonly number[], poll: () => boolean) => boolean

/** What a sync reads between two: nothing. Its radius is no number, so that the one a sync is given is
 *  kept as it came, never a double made again at each call that takes it. */
const NOTHING_READ: RootsRead = {
  roots: [],
  moving: () => false,
  maxRadius: undefined as unknown as number,
}

/** What brings the placements of `table` level with the roots between two whole reads, made once: `read` is written over by each
 *  sync, `of` says the writes it follows, and `done` lets go of what it read. */
function createLevelling(table: ObjectTable, placeCame: PlacesCame | undefined) {
  const read: { -readonly [K in keyof RootsRead]: RootsRead[K] } = { ...NOTHING_READ }
  const owners = visitOwners(table.objects, read)
  let from = NaN,
    to = NaN,
    named: ((write: number) => number) | undefined
  const poll = () => polledSince(table, owners, from, to, named, read)
  const polled = () => true
  return {
    read,
    of(since: number, revision: number, writtenRank?: (write: number) => number) {
      from = since
      to = revision
      named = writtenRank
    },
    /** The placements held level with the roots, and those of the roots that came placed; false where a whole read is due. */
    level(shaped: boolean, grown: boolean, count: number) {
      if (shaped && !grown) return false
      if (!placeCame || (!grown && !table.idle.size)) {
        if (!poll()) return false
      } else if (!placeCame(read, rootsToPlace(table, read.roots, count, from, to, named), poll))
        return false
      const { strayed } = table
      if (!strayed.size) return true
      // The poll found them apart from the placement they shared.
      const ranks = [...strayed].sort((a, b) => a - b)
      strayed.clear()
      return !!placeCame && placeCame(read, ranks, polled)
    },
    done() {
      read.roots = NOTHING_READ.roots
      read.moving = NOTHING_READ.moving
      named = undefined
    },
  }
}

/** @internal The tracker's `sync` of the placements of `table`, `readWhole` reading the roots again
 *  as a whole where a poll cannot bring them level; `ended`, where given, placing the run-time
 *  fields that ended since the last sync, and `placeCame` the roots that came to the list — none of
 *  them read the roots again as a whole. Where the list differs by its stand-ins alone, they alone are
 *  read again, the other placements polled. */
function createSync(
  table: ObjectTable,
  readWhole: (read: RootsRead, from?: number) => void,
  ended?: PlacesEnded,
  placeCame?: PlacesCame,
) {
  const last = unread()
  let lastRevision = NaN
  let lastVersion = NaN
  const levelling = createLevelling(table, placeCame)
  const { read } = levelling
  return (
    roots: readonly TrackedRoot[],
    moving: (rank: number) => boolean,
    epoch: number,
    maxRadius: number,
    revision = NaN,
    writtenRank?: (write: number) => number,
    ranks = 0,
    all = false,
  ) => {
    heldAt(last, maxRadius)
    let shaped = otherThan(last, roots, epoch, ranks)
    const version = ended ? ended.version() : NaN
    const landed = !!ended && (version !== lastVersion || ended.waiting())
    if (!shaped && !landed && revision === lastRevision) return
    levelling.of(lastRevision, revision, writtenRank)
    read.roots = roots
    read.moving = moving
    read.maxRadius = maxRadius
    // A sync that throws half way leaves placements behind: the next one polls.
    lastRevision = NaN
    const since = lastVersion
    lastVersion = NaN
    const head = shaped ? headOf(last, roots, epoch, ranks) : -1
    if (head > 0) {
      table.written.forget()
      readWhole(read, head)
      hold(last, roots, epoch, ranks)
      shaped = false
    }
    const grown = shaped && !!placeCame && grownSince(last, roots, epoch, ranks)
    // The fields that ended placed where the rest is level; a sync that throws there reads the roots
    // as a whole next, the trees it was handed let go.
    const level =
      levelling.level(shaped, grown, grown ? last.count : roots.length) &&
      (!landed || ended!.place(since, read, all))
    if (!level) {
      hold(last, roots, epoch, ranks)
      table.written.forget()
      readWhole(read)
      ended?.read(version)
    } else if (grown) hold(last, roots, epoch, ranks)
    // No field that landed waits: none can come where a placement of the roots that came stands.
    if (table.came.length && !ended?.waiting()) table.came.length = 0
    levelling.done()
    lastVersion = version
    lastRevision = revision
  }
}

/** The tracker's whole read of the roots (`resync`), `placing` listing the fields each root is placed as
 *  and `awaited` hearing those that await theirs, the trees no longer awaited let
 *  go, those `landings` still held placed as landed: made once. */
function wholeReader(placing: Placing, awaited: Awaited, landings: Landings) {
  return (read: RootsRead, from = 0) => {
    // Stand-ins await no field: the roots the last whole read found awaiting theirs stand.
    if (from) return resync(placing, read, undefined, from)
    awaited.whole++
    awaited.read = false
    resync(placing, read, landings.left())
    // `Map.clear` makes a table anew even for an empty map: an entry is written over, never made
    // again, so a whole read of the roots as they stood makes nothing, whether roots await or not.
    if (awaited.byTree.size) awaited.byTree.forEach(awaited.stale)
    awaited.read = true
  }
}

/** How the tracker places the run-time fields `ended` names (`PlacesEnded`), `placing` listing
 *  the fields of the roots `awaited` heard: made once. */
function placesEndedOf(
  ended: EndedFields,
  placing: Placing,
  awaited: Awaited,
  landings: Landings,
): PlacesEnded {
  const { idle } = placing.table
  return {
    version: () => ended.version,
    waiting: () => landings.waiting,
    read(version) {
      landings.clear()
      ended.readTo(version)
    },
    place(since, read, all) {
      const trees = ended.endedSince(since)
      return (
        !!trees &&
        hearEnded(awaited, trees, read.roots, landings, idle) &&
        placeEnded(placing, landings, read, all)
      )
    },
  }
}

/** The tracker of a scene whose meshes' fields are `fields` (by compiled mesh, the tiles of each), over `atlas`; `runtime` gives the
 *  field of a root cut at run time, and `ended` the trees whose builds ended: their placements alone are placed as each lands. Without
 *  it, a caller moves `epoch` when a field lands, and the roots are read again as a whole. `held` says which surfaces the image still
 *  shows as they were (`ObjectTable.held`). */
export function createObjectTracker(
  fields: ReadonlyMap<number, readonly MeshField[]>,
  atlas: AtlasState,
  runtime?: RuntimeField,
  ended?: EndedFields,
  held?: (surface: object) => boolean,
) {
  const table = createObjectTable(atlas, held)
  const { objects } = table
  // The roots `ask` last walked: walked again where `sync` would read them again as a whole.
  const asked = unread()
  // What a whole read lists, and the steps that list each root's fields, made once.
  const index = createPlacedIndex<MeshField, TrackedRoot>()
  const listed = (rank: number, field: MeshField) => listPlaced(index, rank, field)
  const listRoot = (root: TrackedRoot, rank: number) =>
    wantedOf(fields, runtime, root, rank, listed)
  // The roots a whole read finds awaiting their run-time field, placed as each lands.
  const awaited = createAwaited(),
    landings = createLandings()
  const listWhole = (root: TrackedRoot, rank: number) =>
    wantedOf(fields, runtime, root, rank, listed, awaited.hear)
  // Those that came to the list are heard as a whole read hears them, where it ended.
  const whole: Placing = { table, index, listRoot: ended ? listWhole : listRoot }
  const readWhole = wholeReader(whole, awaited, landings)
  const placesEnded = ended && placesEndedOf(ended, { table, index, listRoot }, awaited, landings)
  const placeCame: PlacesCame = (read, ranks, poll) =>
    awaited.read && placeRoots(whole, read, ranks, poll)
  return {
    objects,
    /** Brings the placements level with `roots`; `epoch` changes when the scene changed shape, and
     *  `revision` (`rootsRevision`), where it is given, whenever a root may read otherwise: at the
     *  same one, no placement is polled, each being level with its root since the last sync. Where
     *  `writtenRank` (`rootsRevision.ts`) says what each of its moves named, only the placements
     *  those name are, as long as each named a rank and they are few enough for that to pay.
     *  `ranks` (the layout's `ranksEpoch`) moves when a rank names another root: a compaction keeps
     *  the list and, roots added after it, its count, and a root added so has no placement a poll
     *  would find, nor a rank the last whole read found awaiting its field (`placeEnded`) — the
     *  roots are read again as a whole, once, at the image it moved. A list that only grew has the
     *  roots it gained placed alone (`rootsJoined.ts`). */
    sync: createSync(table, readWhole, placesEnded, placeCame),
    /** Asks what `sync` would ask of `roots` — the field of each root cut at run time, its build
     *  started the first time (`RuntimeField`) — and places nothing: what an image does while the
     *  global field cannot place a field yet (`scene.ts`), so a build runs while its passes
     *  compile, not from the image that can place it. A root a class move retired asks nothing, as
     *  `sync` reads none; the same roots at the same `epoch` are not walked again. */
    ask(roots: readonly TrackedRoot[], epoch: number) {
      if (!runtime || !otherThan(asked, roots, epoch, 0)) return
      hold(asked, roots, epoch, 0)
      for (let rank = 0; rank < roots.length; rank++)
        if (!roots[rank].retired) wantedOf(fields, runtime, roots[rank], rank, NOWHERE)
    },
    /** Whether roots whose field landed wait for the next sync to place them. */
    landing: () => landings.waiting,
    ...frameTakes(table),
  }
}
