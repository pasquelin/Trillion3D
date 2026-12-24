/**
 * THE COPLANAR LAYERS AT A COMPACTION OF THE SESSION'S RANKS (`../ranks/rankMap.ts`), between two
 * images, while the old ranks stand (`coplanarLayers.ts`). A placement let go for good leaves the
 * detector as a hidden one does: its faces out of the map, its layer no longer counted, and the
 * placements laid over it looked at again at the next flush, which brings them down — none to look
 * for when no placement was found above it since it was last looked at. Every placement that stays
 * keeps its serial, its order, its layer, its faces and its marks, moved down to its new rank in
 * place; the faces' owners, the placements waiting to be looked at and those drawn over the faces
 * follow it: no layer moves for the compaction but those laid over a placement let go, and no
 * placement that stays is looked at again for it. The queue is empty between two flushes. A serial
 * a placement takes when next looked at (`RankWords.nextSerial`) follows it as the others do.
 * O(placements + faces), once a compaction.
 */
import { compactHeld, keptBefore, renumberRanks, type Renumbering } from '../ranks/rankMap.ts'
import { MARK_WORDS, under } from './coplanarHeap.ts'
import {
  markDirty,
  neighbours,
  unplace,
  type CoplanarLayers,
  type Detector,
} from './coplanarLayers.ts'

/** Placement `r`, let go for good, out of the detector (see the module's note). */
function leave(s: Detector, r: number) {
  const { ranks } = s
  if (ranks.mark[MARK_WORDS * r + 5]) {
    neighbours(s, r)
    for (let i = 0; i < s.foundCount; i++) if (under(ranks, r, s.found[i])) markDirty(s, s.found[i])
  }
  unplace(s, r)
  if (ranks.layer[r]) s.holding[ranks.layer[r]]--
}

/** `layers` at the placements `r` keeps (see the module's note). */
export function renumberCoplanar(layers: CoplanarLayers, r: Renumbering) {
  const s = layers.detector,
    { ranks, entry } = s,
    held = Math.min(r.before, ranks.serial.length)
  for (let old = 0; old < held; old++) if (r.of(old) < 0 && ranks.serial[old]) leave(s, old)
  compactHeld(ranks.serial, r, held)
  compactHeld(ranks.nextSerial, r, held)
  compactHeld(ranks.after, r, held)
  compactHeld(ranks.nextAfter, r, held)
  compactHeld(ranks.order, r, held)
  compactHeld(ranks.layer, r, held)
  compactHeld(ranks.over, r, held)
  compactHeld(ranks.head, r, held, 1, -1)
  compactHeld(ranks.mark, r, held, MARK_WORDS)
  for (let rank = keptBefore(r, held) - 1; rank >= 0; rank--)
    for (let e = ranks.head[rank]; e >= 0; e = entry.next[e]) entry.owner[e] = rank
  s.dirtyCount = renumberRanks(s.dirty, r, s.dirtyCount)
  s.overCount = renumberRanks(s.overRanks, r, s.overCount)
}
