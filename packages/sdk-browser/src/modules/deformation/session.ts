import type { ClusterRoot, DeformationOutput, PageRec } from '../../geometry/selection/types.ts'

import { createDeformationFrame, type DeformedMesh } from './frame.ts'
import { placementDeformation } from './placementSource.ts'
import { deformedOf } from './source.ts'
import type { MatrixElements } from '../../session/host/matrixElements.ts'
import { rekeyRebound } from '../../placement/growth/growth.ts'
import { createRootHasOutputs, createRowsAnimate, unsourced } from './outputs.ts'
import { createBankTracks } from './bankTracks.ts'
import { createRootTracks } from './rootTracks.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import {
  compactList,
  renumberingOf,
  renumberRanks,
  type Renumbering,
} from '../../placement/ranks/rankMap.ts'

type Capacities = Parameters<typeof placementDeformation>[2]

/** What moves the pages `owner` draws (`placementDeformation`): the node drawing them, or the
 *  sources and tracks of the rows placing them; none for a source drawn at rows holding neither. */
function movedBy(owner: ClusterRoot<PageRec>, capacities: Capacities) {
  const draw = owner.pages[0]?.drawSource,
    rows = draw?.rows
  const source: DeformedMesh | undefined =
    draw?.node ?? (rows?.sources || rows?.banks ? {} : undefined)
  return source && placementDeformation(owner, source, capacities)
}

/** The record `owner` takes of its own (`deformedOf`), or `null`. A source drawn at rows is moved
 *  by the owners of its rows, none by a node of its own; rows whose sources can never be one
 *  (`unsourced`) take none. */
function recordOf(owner: ClusterRoot<PageRec>, capacities: Capacities) {
  if (unsourced(owner.placement?.rows)) return null
  const moved = movedBy(owner, capacities)
  return moved ? deformedOf(moved.mesh, owner, owner.world, moved.capacity) : null
}

/**
 * Whether `roots` give the deformation work: a bank's track to play (`createRootTracks`), a
 * record (`recordOf`) or a page's results (`createRootHasOutputs`). The one rule that loads the stage's
 * code, at the open as at a growth and a start (`families.deformation`); its compute is made
 * wherever the code is.
 */
export function deformsAny(roots: readonly ClusterRoot<PageRec>[]) {
  const capacities: Capacities = new WeakMap()
  const hasOutputs = createRootHasOutputs(),
    playable = createRootTracks()
  return roots.some(
    (root) => playable(root).length > 0 || hasOutputs(root) || !!recordOf(root, capacities),
  )
}

/** What a session's deformation keeps by rank (`createSessionDeformation`). */
type Held = {
  /** The capacity measured for the rows its roots stand on, by the rows, weakly
   *  (`placementDeformation`): rows no root of the session stands on any more — their last let go
   *  by the compaction that packs the ranks without it (`renumberSession`), or replaced by a
   *  growth — take theirs with them. */
  capacities: Capacities
  frame: ReturnType<typeof createDeformationFrame>
  tracks: ReturnType<typeof createBankTracks>
  /** The record of each root by its rank. */
  rankEntry: number[]
  /** The roots with a record of their own, by increasing rank: what a frame walks. */
  recordRanks: number[]
  /** Each root's rank by the world it reads: what a transparent item knows it by. */
  byWorld: Map<object, number>
  /** Made at rest, its module off (`createSessionDeformation`): every root joins it at rest. */
  still: boolean
  /** A root joined it at rest — every one, where it is `still` —: it deforms less than its roots
   *  ask while its module runs (`followDeformationGate`). */
  rested: boolean
  /** The roots parked for good or drawn again so far (`restRank`). */
  rests: number
}

/** What a root at rest plays: no track. */
const AT_REST: ReturnType<ReturnType<typeof createRootTracks>> = []

/** The placements `added` join the records, behind the tracks of the banks they name; `atRest`,
 *  each with no record and no track — its rows read none, its pages their own vertices —, held by
 *  its rank and its world all the same. */
function appendRoots(held: Held, added: readonly ClusterRoot<PageRec>[], atRest: boolean) {
  const { capacities, frame, tracks, rankEntry, recordRanks, byWorld } = held
  const playable = atRest ? () => AT_REST : createRootTracks(),
    rowsAnimate = createRowsAnimate()
  if (atRest && added.length) held.rested = true
  const plays = added.map(playable)
  for (const named of plays) for (const track of named) tracks.join(track.banks)
  const own = (root: ClusterRoot<PageRec>, k: number) =>
    atRest || (plays[k].length && !rowsAnimate(root.placement?.rows))
      ? null
      : recordOf(root, capacities)
  const first = frame.append(added.map(own))
  added.forEach((root, k) => {
    const rank = rankEntry.length
    rankEntry.push(first + k)
    if (frame.bases[first + k]) recordRanks.push(rank)
    byWorld.set(root.world, rank)
    const moved = plays[k].length ? movedBy(root, capacities) : undefined
    if (moved) tracks.add(rank, root, moved.mesh, first + k)
  })
}

/** The placements whose world was `old` stand on `world` now (a growth of their rows): their
 *  records follow, found by the new view as the old. */
function rebindWorlds(
  { byWorld, frame, rankEntry }: Held,
  rebound: ReadonlyMap<MatrixElements, MatrixElements>,
) {
  rekeyRebound(byWorld, rebound, (rank, world) => frame.rebind(rankEntry[rank], world))
}

/** A session's deformation holding no root yet: its frame of records, its banks' tracks; `still`,
 *  made at rest. */
function createHeld(still: boolean): Held {
  const frame = createDeformationFrame()
  return {
    ...{ capacities: new WeakMap(), frame, tracks: createBankTracks(frame) },
    ...{ rankEntry: [], recordRanks: [], byWorld: new Map(), still, rested: still, rests: 0 },
  }
}

/** What the rows of the root at `rank` carry (`rowWord`), the block lying from float `base` of the
 *  pool: one plus the first float of the record they read, the track's or the root's own. */
function wordOfRank({ frame, tracks, rankEntry }: Held, base: number, rank: number) {
  const at = frame.bases[tracks.named(rank) ?? rankEntry[rank]] ?? 0
  return at ? base + at : 0
}

/** Where the vertices of the root at `rank` lie (`frame.posedBox`), into `out` at `o`: none for a
 *  root whose rows read a bank's track or nothing, nor for one the session holds no record of. */
function posedBoxOfRank(
  { frame, tracks, rankEntry }: Held,
  rank: number,
  out: Float32Array,
  o: number,
) {
  const entry = rankEntry[rank] ?? -1,
    named = tracks.named(rank)
  return entry >= 0 && (named === undefined || named === entry) && frame.posedBox(entry, out, o)
}

/** The root at `rank` parked for good by a class move, or drawn again (`ClusterRoot.retired`):
 *  its own record written by no frame meanwhile, and cold the frame it is drawn again
 *  (`frame.rest`); a root that can play a bank's track played by no frame meanwhile, and its
 *  state read anew at the next, at the time its track's clock stands at (`tracks.rest`). */
function restRank(held: Held, rank: number, retired: boolean) {
  const { frame, rankEntry, tracks } = held,
    entry = rankEntry[rank]
  held.rests++
  if (entry !== undefined) frame.rest(entry, retired)
  tracks.rest(rank, retired)
}

/**
 * The session's records at the ranks `ranks` keeps (`../../placement/ranks/rankMap.ts`), `roots`
 * the roots at the ranks before, between two images: the records the roots let go held — their own,
 * with one or none — leave the frame, those that stay and the tracks' moved down the block in their
 * order (`DeformationFrame.renumber`), the tracks' rows and the banked roots following
 * (`bankTracks.ts`, `renumberTracks`); each root's record, the walk and the worlds a transparent item knows a
 * root by at the new ranks — a world placing several roots naming the last that stays, as at their
 * join. Returns the result blocks the roots let go held alone: their own, a banked root's those it
 * owns (`BankedRoot.own`), the blocks of a page list no banked root that stays plays.
 */
function renumberSession(held: Held, roots: readonly ClusterRoot<PageRec>[], ranks: Renumbering) {
  const { frame, tracks, rankEntry, recordRanks, byWorld } = held
  if (rankEntry.length !== ranks.before) throw new Error('DEFORMATION_RANKS')
  const letGo = new Uint8Array(frame.count),
    blocks: (DeformationOutput | undefined)[] = []
  for (let rank = 0; rank < rankEntry.length; rank++) {
    if (ranks.of(rank) >= 0) continue
    letGo[rankEntry[rank]] = 1
    if (!tracks.plays(rank)) appendAll(blocks, roots[rank].deformationOutputs ?? [])
  }
  const entries = renumberingOf(frame.count, (entry) => !letGo[entry])
  frame.renumber(entries)
  appendAll(blocks, tracks.renumber(ranks, entries))
  // The record of a root that stays is its own, never let go: each renumbered, none dropped.
  compactList(rankEntry, ranks)
  renumberRanks(rankEntry, entries)
  recordRanks.length = renumberRanks(recordRanks, ranks)
  byWorld.clear()
  roots.forEach((root, rank) => {
    const now = ranks.of(rank)
    if (now >= 0) byWorld.set(root.world, now)
  })
  return blocks
}

/** What a session's deformation answers of the roots `held` holds by rank and does to them
 *  (`createSessionDeformation`), none an accessor. */
function rankCalls(held: Held) {
  const { frame, rankEntry } = held
  return {
    /** The placements on worlds `rebound` maps, their records following (`rebindWorlds`). */
    rebind: (rebound: ReadonlyMap<MatrixElements, MatrixElements>) => rebindWorlds(held, rebound),
    /** The roots with a record of their own, increasing. */ recordRanks: held.recordRanks,
    /** The record of the root at `rank`, -1 for a rank the session holds none of. */
    entryOf: (rank: number) => rankEntry[rank] ?? -1,
    /** Where the vertices of the root at `rank` lie this frame and the last, in its palette's
     *  space (`frame.posedBox`), into `out` at `o`: none for a root whose rows read a bank's track
     *  or nothing, the track's palette the GPU's, nor for one the session holds no record of. */
    posedBoxOf: (rank: number, out: Float32Array, o = 0) => posedBoxOfRank(held, rank, out, o),
    /** The root at `rank` parked for good by a class move, or drawn again (`restRank`). */
    retire: (rank: number, retired: boolean) => restRank(held, rank, retired),
    /** Another number once a root was parked for good or drawn again (`retire`). */ rests: () =>
      held.rests,
    /** The records at the ranks a compaction keeps of `roots`, the roots before it
     *  (`renumberSession`): the result blocks let go. */
    renumber: (roots: readonly ClusterRoot<PageRec>[], ranks: Renumbering) =>
      renumberSession(held, roots, ranks),
    /** Frame `tick`'s records (`frame.update`): every one deforms. Returns whether a record
     *  moved. */
    update: (tick: number) => frame.update(tick),
  }
}

/**
 * A session's GPU deformation: one record per deformed root of its cut (`frame.ts`) and one per
 * track of the animation banks its roots name (`bankTracks.ts`), the block of records placed in
 * the float pool the page passes bind (`place`), and the word a row carries to name the record it
 * reads (`PageInfo.deform`): its root's own, or, for a root playing a bank's track, the track's
 * while it animates and none while it rests. Roots joining the session later take records behind
 * the others' (`append`), at the rank the cut gives them, the tracks of the banks they name before
 * theirs: a root's rank names its own record through `entryOf`, the word its rows carry through
 * `rowWord`, a transparent item's world through `wordOfWorld`, and that item's root's rank through
 * `rankOfWorld`. A root playing a bank's tracks
 * alone — no source of its rows moving it (`createRowsAnimate`) — takes no record of its own. Made
 * `still`, while the deformation module is off, it is the deformation of a session whose roots
 * deform nothing: each root joins it at rest (`appendRoots`), held by its rank and its world for
 * the transparent items that name it, and no frame walks a record.
 */
export function createSessionDeformation(
  roots: readonly ClusterRoot<PageRec>[] = [],
  still = false,
) {
  let base = 0
  const held = createHeld(still)
  const { frame, tracks, rankEntry, byWorld } = held
  /** The roots `added` join, behind the others; `atRest`, each with no record and no track — every
   *  one of a deformation made `still`. */
  const append = (added: readonly ClusterRoot<PageRec>[], atRest = still) =>
    appendRoots(held, added, atRest)
  append(roots)
  /** What the rows of root `rank` carry (`rowWord`). */
  const wordOf = (rank: number) => wordOfRank(held, base, rank)
  return {
    frame,
    tracks,
    append,
    /** The roots the session holds records for: the rank the next one joins at. */
    get ranks() {
      return rankEntry.length
    },
    ...rankCalls(held),
    /** Whether any root deforms. */
    get any() {
      return frame.deforming > 0
    },
    /** Made at rest, its module off: no root of it deforms. */
    still,
    /** Whether a root joined it at rest — every one, where it is `still` (`Held.rested`). */
    get rested() {
      return held.rested
    },
    /** Floats the float pool keeps after its vertices for the block: the room the records have. */
    get floats() {
      return frame.block.length
    },
    /** The block lies from float `offset` of the pool. */
    place(offset: number) {
      base = offset
    },
    /** The block's first float in the pool. */
    get base() {
      return base
    },
    /** What a row of `placement` carries: the first float in the pool plus one of the record it
     *  reads (`tracks.named`, else its root's own), zero when it reads none. */
    rowWord: (placement: number | undefined) => (placement === undefined ? 0 : wordOf(placement)),
    /** `rowWord` of the root placed by `world`: a transparent item's. */
    wordOfWorld(world: object) {
      const rank = byWorld.get(world)
      return rank === undefined ? 0 : wordOf(rank)
    },
    /** The rank of the root placed by `world` — its placement's in the cut's worlds and in the poses the
     *  last drawn frame drew (`../../geometry/dag/previousPoses.ts`) —, `none` where no root is: a
     *  transparent item's, which the layers' motion takes its step at
     *  (`../../blend/layerMotionWgsl.ts`). */
    rankOfWorld: (world: object, none: number) => byWorld.get(world) ?? none,
  }
}

export type SessionDeformation = ReturnType<typeof createSessionDeformation>
