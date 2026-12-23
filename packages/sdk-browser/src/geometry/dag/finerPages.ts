import type { PackedDag } from './types.ts'
import { infoAt } from '../selection/placements.ts'
import { lastAtMost } from '../../../../math/src/scalar/search.ts'
import { grownLength, resized } from '../../../../math/src/sequence/resized.ts'

/** The cluster records named at most between two takes, and the pages one take visits at most.
 *  Declared: what a frame's streaming lands, with room to spare; past it, a take names none and
 *  answers that any page may be concerned. */
export const FINER_PAGES = 4096

/** The placements of `packed` linked by share, as the packing places them, once. */
function placementsByShare(packed: PackedDag) {
  /** Each share's first cluster record, the last placement linked to it and, per placement, the one
   *  linked before it (-1: none); the placements linked so far. */
  const bases: number[] = [],
    lastOf: number[] = []
  let before = new Int32Array(0),
    linked = 0
  return {
    /** The shares and the placements packed since the last call, linked. */
    follow() {
      const { cutLinks, shares, infoShift } = packed
      for (let s = bases.length; s < shares.length; s++) {
        bases.push(infoAt(infoShift, shares[s], cutLinks[shares[s]].pageBase))
        lastOf.push(-1)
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
      }
    },
    /** Cluster record `n` handed to `visit` at every placement of its share, by the placement and its
     *  rank there; what is left of `left` visits, below 0 when they are more. */
    visit(n: number, left: number, visit: (world: number, rank: number) => void) {
      const s = lastAtMost(bases, n)
      for (let w = lastOf[s]; w >= 0; w = before[w]) {
        if (left-- === 0) return -1
        visit(w, n - bases[s])
      }
      return left
    },
    get hostBytes() {
      return before.byteLength
    },
  }
}

/**
 * THE CLUSTERS WHOSE FINER GROUP CAME IN SINCE THE LAST TAKE, for what holds an image of them: a
 * shadow page a cluster was drawn into for want of its finer group is drawn again once that group is
 * ready (`shadowsFollowFiner`, `../../lighting/shadows/casters/followChanges.ts`).
 *
 * The residency upload names them by cluster record (`note`), one for every placement of a share
 * (`PackedDag.shares`); a take visits each at every placement of its share. The placements are
 * linked by share as the packing places them, once: a take costs the clusters named and their
 * placements, at most `FINER_PAGES`, never the world's.
 */
export function createFinerPages(packed: PackedDag) {
  const placements = placementsByShare(packed)
  let records = new Int32Array(8),
    count = 0,
    /** More clusters were named than the list holds: none is, any may be concerned. */
    spilled = false
  const spill = () => {
    spilled = true
    count = 0
  }
  return {
    /** The finer group of cluster record `n`, itself ready before, came to be ready. */
    note(n: number) {
      if (spilled) return
      if (count === FINER_PAGES) return spill()
      if (count === records.length)
        records = resized(records, grownLength(records.length, count + 1))
      records[count++] = n
    },
    /** Each page of a cluster named since the last take, by its placement and its rank there, handed
     *  to `visit`; false when they are more than a take visits: any page may then be concerned,
     *  those visited included. */
    take(visit: (world: number, rank: number) => void) {
      const whole = !spilled
      const named = count
      count = 0
      spilled = false
      if (!named) return whole
      placements.follow()
      let left = FINER_PAGES
      for (let i = 0; i < named && left >= 0; i++) left = placements.visit(records[i], left, visit)
      return left >= 0
    },
    /** This cut replaces the one that kept `older`: what was named there and not taken yet is not
     *  lost, its records ranked otherwise here. */
    adopt(older: { readonly waiting: boolean }) {
      if (older.waiting) spill()
    },
    /** Whether a cluster was named since the last take. */
    get waiting() {
      return spilled || count > 0
    },
    get hostBytes() {
      return records.byteLength + placements.hostBytes
    },
  }
}

export type FinerPages = ReturnType<typeof createFinerPages>
