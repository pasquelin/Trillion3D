import type { PackedDag } from './types.ts'
import type { ClusterStructureIndex } from '../selection/types.ts'
import { infoAt } from '../selection/placements.ts'
import { lastAtMost } from '../../../../math/src/scalar/search.ts'
import { grownLength, resized } from '../../../../math/src/sequence/resized.ts'

/** The cluster records named one by one at most between two takes, and the boxes a frame declares for
 *  them at most. Declared: what a frame's streaming lands, with room to spare; past it the shares are
 *  named whole, and their placements boxed by zones (`shadowsFollowFiner`). */
export const FINER_PAGES = 4096

/** A share with clusters whose finer group came in: its links, the ranks of those clusters — null when
 *  any of them may be —, the count of its placements and a walk of them. */
export interface FinerShare {
  readonly first: number
  readonly structure: ClusterStructureIndex | undefined
  readonly pageCount: number
  ranks: number[] | null
  readonly placements: number
  visit(each: (world: number) => void): void
}

/** The placements of `packed` linked by share, as the packing places them, once. */
function placementsByShare(packed: PackedDag) {
  /** Each share's first cluster record, the last placement linked to it, their count and, per
   *  placement, the one linked before it (-1: none); the placements linked so far. */
  const bases: number[] = [],
    lastOf: number[] = [],
    counts: number[] = []
  let before = new Int32Array(0),
    linked = 0
  return {
    bases,
    /** The shares and the placements packed since the last call, linked. */
    follow() {
      const { cutLinks, shares, infoShift } = packed
      for (let s = bases.length; s < shares.length; s++) {
        bases.push(infoAt(infoShift, shares[s], cutLinks[shares[s]].pageBase))
        lastOf.push(-1)
        counts.push(0)
      }
      if (before.length < cutLinks.length)
        before = resized(before, grownLength(before.length, cutLinks.length))
      for (; linked < cutLinks.length; linked++) {
        const { pageBase, pageCount } = cutLinks[linked]
        // A placement of no page has no cluster, and may share its base with another share's.
        if (!pageCount) continue
        const s = lastAtMost(bases, infoAt(infoShift, linked, pageBase))
        before[linked] = lastOf[s]
        lastOf[s] = linked
        counts[s]++
      }
    },
    /** Share `s`, named by `ranks`. */
    share(s: number, ranks: number[] | null): FinerShare {
      const first = packed.shares[s],
        { structure, pageCount } = packed.cutLinks[first]
      return {
        ...{ first, structure, pageCount, ranks, placements: counts[s] },
        visit(each) {
          for (let w = lastOf[s]; w >= 0; w = before[w]) each(w)
        },
      }
    },
    get hostBytes() {
      return before.byteLength
    },
  }
}

/**
 * THE CLUSTERS WHOSE FINER GROUP CAME IN SINCE THE LAST TAKE, for what holds an image of them: a
 * shadow page a cluster was drawn into for want of its finer group is drawn again once that group is
 * ready (`shadowsFollowFiner`, `../../lighting/shadows/casters/finerBoxes.ts`).
 *
 * The residency upload names them by cluster record (`note`), one for every placement of a share
 * (`PackedDag.shares`); a take hands the shares over. The placements are linked by share as the packing places
 * them, once.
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
    placements.follow()
    for (let i = 0; i < count; i++) whole.add(lastAtMost(placements.bases, records[i]))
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
    /** The shares named since the last take. */
    take(): FinerShare[] {
      placements.follow()
      const named = new Map<number, FinerShare>()
      if (every) for (let s = 0; s < placements.bases.length; s++) whole.add(s)
      for (const s of whole) named.set(s, placements.share(s, null))
      for (let i = 0; i < count; i++) {
        const s = lastAtMost(placements.bases, records[i])
        let share = named.get(s)
        if (!share) named.set(s, (share = placements.share(s, [])))
        share.ranks?.push(records[i] - placements.bases[s])
      }
      whole.clear()
      count = 0
      every = false
      return [...named.values()]
    },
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
      return records.byteLength + placements.hostBytes
    },
  }
}

export type FinerPages = ReturnType<typeof createFinerPages>
