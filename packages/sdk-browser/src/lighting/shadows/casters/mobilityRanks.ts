/**
 * THE MOBILITY AT A COMPACTION OF THE SESSION'S RANKS (`../../../placement/ranks/rankMap.ts`),
 * between two images: every table by placement (`mobilityState.ts`) follows the renumbering of the
 * roots in place, run by run — whether each placement moves, when it last moved, the pose it was
 * seen at, its words, whether it left the scene, the parent slot it follows —, and the room the
 * placements let go leave at the end is emptied as room no placement wrote, so a root that joins
 * there arrives as a new one. The moving placements and those touched follow in their order, the
 * count is the placements that stay of those the state was sized for, and the arrival bits move
 * with their placements, every word of them sent again: the buffer the diff reads holds them at the
 * ranks before. Nothing arrives, nothing turns static: the shadows keep what they cached of every
 * placement that stays. O(placements), once a compaction.
 */
import {
  compactRuns,
  keptBefore,
  renumberMarks,
  renumberRanks,
  type Renumbering,
} from '../../../placement/ranks/rankMap.ts'
import type { ChangedRuns } from '../../../geometry/residency/ranges.ts'
import { setBit } from '../../../../../math/src/scalar/bits.ts'
import { MOBILITY_WORLD_SPACE } from '../mobilityBits.ts'
import type { MobilityState } from './mobilityState.ts'

/** A table of the state, its entries numbers. */
type Table = {
  copyWithin(target: number, start: number, end: number): unknown
  fill(value: number, start?: number, end?: number): unknown
}

/** `table`, `stride` entries a placement of its first `held`, at the placements `r` keeps: the
 *  entries the ones let go leave past them `empty`. */
function compactTable(table: Table, r: Renumbering, held: number, stride: number, empty = 0) {
  compactRuns(table, r, stride)
  table.fill(empty, keptBefore(r, held) * stride, held * stride)
}

/** `bits`, a bit a placement, at the placements `r` keeps: a table of the same length. */
function renumberBits(bits: Uint32Array, r: Renumbering) {
  const moved = new Uint32Array(bits.length)
  for (let word = 0; word < bits.length; word++)
    for (let set = bits[word]; set !== 0; set &= set - 1) {
      const now = r.of(word * 32 + 31 - Math.clz32(set & -set))
      if (now >= 0) setBit(moved, now)
    }
  return moved
}

/** `words` naming the words of `bits` that hold a set bit, them alone. */
function markHeld(words: ChangedRuns, bits: Uint32Array) {
  words.clear()
  for (let word = 0; word < bits.length; word++) if (bits[word]) words.mark(word)
}

/** The arrivals and those the image encoded last carries at the placements `r` keeps, every word
 *  of them sent again (`mobilityArrivals.ts`). */
function renumberArrivals(s: MobilityState, r: Renumbering) {
  s.arrivals = renumberBits(s.arrivals, r)
  s.carried = renumberBits(s.carried, r)
  markHeld(s.lit, s.arrivals)
  markHeld(s.carriedWords, s.carried)
  for (let word = 0; word < s.arrivals.length; word++) s.unsent.mark(word)
}

/** `s` at the placements `r` keeps (see the module's note). */
export function renumberPlacements(s: MobilityState, r: Renumbering) {
  const held = s.count,
    count = keptBefore(r, held)
  compactTable(s.moving, r, held, 1)
  compactTable(s.lastMoved, r, held, 1)
  compactTable(s.poses, r, held, 16)
  compactTable(s.words, r, held, 1)
  compactTable(s.disable, r, held, 1)
  compactTable(s.reach, r, held, 1)
  compactTable(s.left, r, held, 1)
  // Sized by the links themselves, which may come before the state is sized.
  compactTable(s.leads, r, s.leads.length, 1, -1)
  s.movingList.length = renumberRanks(s.movingList, r)
  renumberMarks(s.changed, r)
  s.count = count
  s.arrived = keptBefore(r, s.arrived)
  s.worldSpace = 0
  for (let rank = 0; rank < count; rank++) if (s.words[rank] & MOBILITY_WORLD_SPACE) s.worldSpace++
  renumberArrivals(s, r)
}
