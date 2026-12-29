/**
 * THE BANKED ROOTS of a session's animation banks (`bankTracks.ts`): the roots that can play a
 * bank's track, in the order they joined and by rank, what each reads, and those a frame plays —
 * none a class move parked (`ClusterRoot.retired`, `rest`): a parked root marks no track used,
 * declares no move and is walked by no frame; drawn again, it reads its state anew at the next
 * play, at the time its track's clock stands at then.
 */
import type { BankTrack } from '../../../../sdk-core/src/scene/core/animationBanks.ts'
import { boundsMove } from './bankScreen.ts'
import type { ClusterRoot, DeformationOutput, PageRec } from '../../geometry/selection/types.ts'
import type { Renumbering } from '../../placement/ranks/rankMap.ts'
import type { DeformedMesh, DeformationFrame } from './frame.ts'

/** What a banked root reads (`BankedRoot.reads`) when it is no track's rank: its own record and
 *  results, or nothing. */
export const OWN = -2,
  REST = -1

/** What a root drawn again by a class move read: nothing any play gives, so that its next play
 *  finds what it reads changed, its rows pointed at it and its shadows drawn again. */
const WOKEN = -3

/** A root that can play a bank's track, and what it reads this frame. */
export type BankedRoot = {
  /** Its rank in the cut. */
  rank: number
  readonly root: ClusterRoot<PageRec>
  /** What it plays by (`placementDeformation`): its track now is `mesh.bank`. */
  readonly mesh: DeformedMesh
  /** Its own record's rank in the frame — none there for a root with no record —, its own
   *  results, and which of `OWN` and `REST` it reads while it plays no track. */
  entry: number
  readonly own: (DeformationOutput | undefined)[] | undefined
  readonly idle: number
  /** The track's rank it reads, `OWN` or `REST`. */
  reads: number
  /** This frame: whether `reads` changed, how far its pages reach past their rest boxes, and
   *  whether what it draws moved — what it reads moved, or it reads another. */
  flipped: boolean
  reach: number
  moved: boolean
  /** Parked for good by a class move: no frame plays it (`playing`). */
  resting: boolean
}

/** The banked roots `roots`, in the order they joined, and by rank (`byRank`), at the ranks `ranks`
 *  keeps, each one's own record at its place `entries` keeps (`../../placement/ranks/rankMap.ts`),
 *  in their order; returns those let go. */
function renumberBanked(
  roots: BankedRoot[],
  byRank: (BankedRoot | undefined)[],
  ranks: Renumbering,
  entries: Renumbering,
) {
  const gone: BankedRoot[] = []
  let kept = 0
  byRank.length = 0
  for (const banked of roots) {
    const rank = ranks.of(banked.rank)
    if (rank < 0) {
      gone.push(banked)
      continue
    }
    banked.rank = rank
    banked.entry = entries.of(banked.entry)
    roots[kept++] = byRank[rank] = banked
  }
  roots.length = kept
  return gone
}

/** The record the rows of `banked` name now: that of the track of `tracks` it plays, its own, -1 for none; `undefined` for no banked root. */
function namedOf(banked: BankedRoot | undefined, tracks: readonly { readonly entry: number }[]) {
  if (!banked) return undefined
  if (banked.reads >= 0) return tracks[banked.reads].entry
  return banked.reads === OWN ? banked.entry : -1
}

/** The most a vertex of `banked` moves under the track of `tracks` it plays (`boundsMove`), its reach where it plays none. */
function moveOf(banked: BankedRoot | undefined, tracks: readonly BankTrack[]) {
  if (!banked || banked.reads < 0) return banked?.reach ?? 0
  const { banks, item } = tracks[banked.reads]
  return boundsMove(banks.items[item].bounds, banked.root.localBox)
}

/** The banked roots, in the order they joined, and by rank: how one is added, whether it plays
 *  a track, the record its rows name, those a frame plays, and how a class move parks one. */
export function createBankedRoots(
  frame: DeformationFrame,
  t: { readonly tracks: readonly (BankTrack & { readonly entry: number })[] },
) {
  const roots: BankedRoot[] = [],
    byRank: (BankedRoot | undefined)[] = []
  /** The roots a frame plays, listed again after a join or a park. */
  let playing: readonly BankedRoot[] = roots,
    listed = true
  return {
    roots,
    /** The roots a frame plays: every one but those a class move parked. */
    get playing() {
      if (!listed) playing = roots.filter((banked) => !banked.resting)
      listed = true
      return playing
    },
    /** Root `rank` can play a track, `mesh` naming the one it plays (`DeformedMesh.bank`), its own
     *  record at `entry` of the frame and its own results those it holds now. */
    add(rank: number, root: ClusterRoot<PageRec>, mesh: DeformedMesh, entry: number) {
      const own = root.deformationOutputs,
        idle = own || frame.bases[entry] ? OWN : REST
      roots.push(
        (byRank[rank] = {
          ...{ rank, root, mesh, entry, own, idle, reads: idle },
          ...{ flipped: false, reach: 0, moved: false, resting: false },
        }),
      )
      listed = false
    },
    /** Root `rank` parked for good by a class move, or drawn again (`ClusterRoot.retired`). */
    rest(rank: number, resting: boolean) {
      const banked = byRank[rank]
      if (!banked || banked.resting === resting) return
      banked.resting = resting
      if (!resting) banked.reads = WOKEN
      listed = false
    },
    /** Whether root `rank` can play a track. */
    plays: (rank: number) => byRank[rank] !== undefined,
    /** The banked roots at the ranks `ranks` keeps (`renumberBanked`), listed again; returns those
     *  let go. */
    renumber(ranks: Renumbering, entries: Renumbering) {
      const gone = renumberBanked(roots, byRank, ranks, entries)
      listed = false
      return gone
    },
    /** How far the pages of root `rank` reach past their rest boxes this frame (`BankedRoot.reach`), 0 for a root that plays no
     *  track. */
    reachOf: (rank: number) => byRank[rank]?.reach ?? 0,
    /** The most a vertex of root `rank` moves under the track it plays this frame (`boundsMove`), its reach where it plays none. */
    moveOf: (rank: number) => moveOf(byRank[rank], t.tracks),
    /** The record the rows of root `rank` name now, -1 for none, while it can play a track;
     *  `undefined` for any other root, whose rows name its own. */
    named: (rank: number) => namedOf(byRank[rank], t.tracks),
  }
}
