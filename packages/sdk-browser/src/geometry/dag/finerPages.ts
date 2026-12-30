import type { PackedDag } from './types.ts'
import type { FinerZones } from '../../lighting/shadows/casters/finerZones.ts'
import type { ClusterStructureIndex } from '../selection/types.ts'
import { infoAt, UNSEATED } from '../selection/placements.ts'
import { slotOfShare } from './pack/packSlots.ts'
import { shareAt, shareInfoBase } from './readiness.ts'
import { grownLength, resized } from '../../../../math/src/sequence/resized.ts'

/** The cluster records named one by one at most between two takes, and the boxes a frame declares for
 *  them at most. Declared: what a frame's streaming lands, with room to spare. Past it the shares are
 *  named whole; a share whose boxes alone pass it has its clusters joined (`shadowsFollowFiner`). */
export const FINER_PAGES = 4096

/** The placements linked to their share a take at most: a few hundredths of a microsecond each. */
const LINKED = 1 << 14

/** A share with clusters whose finer group came in: its links, the ranks of those clusters — null when
 *  any of them may be —, the count of its placements and a walk of them. */
export interface FinerShare {
  readonly first: number
  readonly structure: ClusterStructureIndex | undefined
  readonly pageCount: number
  ranks: number[] | null
  readonly placements: number
  /** The last placement of the share, and the one packed before placement `w`; -1: none. */
  readonly last: number
  before(w: number): number
  visit(each: (world: number) => void): void
}

/** Placements linked together: the first and the last linked, and their count. */
type Chain = { first: number; last: number; count: number }

const unlinked = (): Chain => ({ first: -1, last: -1, count: 0 })

/** The chain of a placement of `packed` that has pages: that of its share, `chains` of them based at
 *  `bases`. An HLOD actor takes one slot, then another, or none (`PackedDag.slots`): its placements
 *  are linked by its cell. The pages they share are another list each time its records come or go
 *  (`../../frame/prepare/lateActors.ts`). */
function chainsOf(packed: PackedDag, bases: readonly number[], chains: readonly Chain[]) {
  const actors = new Map<number, Chain>()
  return (w: number) => {
    const { cutLinks, infoShift, slots, worldSources } = packed
    if (infoShift[w] !== UNSEATED) {
      const s = shareAt(packed, bases, infoAt(infoShift, w, cutLinks[w].pageBase))
      if (slotOfShare(slots, s) < 0) return chains[s]
    }
    const { cell } = worldSources[w].hlod!
    let chain = actors.get(cell)
    if (!chain) actors.set(cell, (chain = unlinked()))
    return chain
  }
}

/** The placements of `packed` linked by share, as the packing places them, once; an actor's share is
 *  the slot it sits in. */
function placementsByShare(packed: PackedDag) {
  /** Each share's first cluster record and its chain, that of a slot unused; per placement, the one
   *  linked before it (-1: none); the placements linked so far. */
  const bases: number[] = [],
    chains: Chain[] = [],
    chainOf = chainsOf(packed, bases, chains)
  let before = new Int32Array(0),
    linked = 0
  return {
    bases,
    /** The shares packed since the last call, by their first record. */
    name() {
      for (let s = bases.length; s < packed.shares.length; s++) {
        bases.push(shareInfoBase(packed, s))
        chains.push(unlinked())
      }
    },
    /** The placements packed since the last call linked, `LINKED` at most; whether all are. */
    follow() {
      const { cutLinks } = packed
      if (before.length < cutLinks.length)
        before = resized(before, grownLength(before.length, cutLinks.length))
      const end = Math.min(cutLinks.length, linked + LINKED)
      for (; linked < end; linked++) {
        // A placement of no page has no cluster, and may share its base with another share's.
        if (!cutLinks[linked].pageCount) continue
        const chain = chainOf(linked)
        before[linked] = chain.last
        if (chain.first < 0) chain.first = linked
        chain.last = linked
        chain.count++
      }
      return linked === cutLinks.length
    },
    /** The share cluster record `n` lies in. */
    shareOf: (n: number) => shareAt(packed, bases, n),
    /** The first placement of the share placement `w` reads (`FinerShare.first`); -1: none. */
    firstOf: (w: number) => (w < linked && packed.cutLinks[w].pageCount ? chainOf(w).first : -1),
    /** Share `s`, named by `ranks`; undefined for a slot no actor sits in, or one of no page. */
    share(s: number, ranks: number[] | null): FinerShare | undefined {
      const w = packed.shares[s]
      if (w < 0) return undefined
      const { first, last, count } = chainOf(w)
      if (first < 0) return undefined
      const { structure, pageCount } = packed.cutLinks[first]
      return {
        ...{ first, structure, pageCount, ranks, placements: count, last },
        before: (w) => before[w],
        visit(each) {
          for (let w = last; w >= 0; w = before[w]) each(w)
        },
      }
    },
    get hostBytes() {
      return before.byteLength
    },
  }
}

/** The shares `whole` names whole, and those the cluster records `records`, each once, name, by share. What a slot's actor
 *  named before it left goes with it: the share is that of who sits there now, or none. */
function sharesNamed(
  placements: ReturnType<typeof placementsByShare>,
  whole: ReadonlySet<number>,
  records: Iterable<number>,
) {
  const named = new Map<number, FinerShare>()
  const nameShare = (s: number, ranks: number[] | null) => {
    const share = named.get(s) ?? placements.share(s, ranks)
    if (share) named.set(s, share)
    return share
  }
  for (const s of whole) nameShare(s, null)
  for (const record of records) {
    const s = placements.shareOf(record),
      share = nameShare(s, []),
      rank = record - placements.bases[s]
    if (share && rank < share.pageCount) share.ranks?.push(rank)
  }
  return named
}

/**
 * THE CLUSTERS WHOSE FINER GROUP CAME IN SINCE THE LAST TAKE, for what holds an image of them: a
 * shadow page a cluster was drawn into for want of its finer group is drawn again once that group is
 * ready (`shadowsFollowFiner`, `../../lighting/shadows/casters/finerBoxes.ts`).
 *
 * The residency upload names them by cluster record (`note`), one for every placement of a share
 * (`PackedDag.shares`); a take hands the shares over. The placements are linked by share as the packing places
 * them, once, `LINKED` a take at most.
 */
export function createFinerPages(packed: PackedDag) {
  const placements = placementsByShare(packed)
  /** The shares named whole: more clusters were named than the list holds. */
  const whole = new Set<number>()
  let records = new Int32Array(8),
    count = 0,
    /** Every share is: a cut this one replaces named some. */
    every = false
  const fold = () => {
    placements.name()
    for (let i = 0; i < count; i++) whole.add(placements.shareOf(records[i]))
    count = 0
  }
  return {
    /** The finer group of cluster record `n`, itself ready before, came to be ready. */
    note(n: number) {
      if (count === FINER_PAGES) fold()
      if (count === records.length)
        records = resized(records, grownLength(records.length, count + 1))
      records[count++] = n
    },
    /** The shares named since the last take, each handed to `told`: one it answers false for stays named.
     *  Whether none stays: before every placement is linked, all of them do. */
    take(told: (share: FinerShare) => boolean) {
      placements.name()
      if (!placements.follow()) return false
      if (every) for (let s = 0; s < placements.bases.length; s++) whole.add(s)
      const named = sharesNamed(placements, whole, new Set(records.subarray(0, count)))
      whole.clear()
      count = 0
      every = false
      for (const [s, share] of named) {
        if (told(share)) continue
        if (!share.ranks) whole.add(s)
        // Named before, so the list has the room.
        else for (const rank of share.ranks) records[count++] = placements.bases[s] + rank
      }
      return !whole.size && !count
    },
    firstOf: placements.firstOf,
    /** The zones the placements of its large shares are kept in, made by the first arrival that needs
     *  them (`shadowsFollowFiner`): they go with the cut. */
    zones: undefined as FinerZones | undefined,
    /** This cut replaces the one that kept `older`: what was named there and not taken yet is not
     *  lost, its records ranked otherwise here. */
    adopt(older: { readonly waiting: boolean }) {
      every ||= older.waiting
    },
    /** Whether a cluster was named since the last take. */
    get waiting() {
      return every || whole.size > 0 || count > 0
    },
    get hostBytes() {
      return records.byteLength + placements.hostBytes + (this.zones?.hostBytes ?? 0)
    },
  }
}

export type FinerPages = ReturnType<typeof createFinerPages>
