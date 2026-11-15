/**
 * WHICH CELL FILES OF THE WORLD STAY HIDDEN, LOADED (`worldFiles.ts`, `settle`): one whose HLOD 0
 * cell, wished and waited for, is not visible and has an actor drawn over it — the distance rule's
 * own, built and resident (`worldReady.ts`, `actorOver`) —, which stands for every file of the
 * cell: the file shows in the sync its cell turns visible (`worldFollow.ts`), its area drawn by that
 * actor meanwhile (`fileHeld`); and, while a load blocks on slow streaming, one the load does not
 * wait for. A load never waits for a file held under an actor (`../../partition/slowStreaming.ts`):
 * its area is drawn, and its cell, which no block lets turn visible, would hold the images back for
 * good. Where no actor is drawn over its cell, a file loaded shows: held, nothing would draw there.
 *
 * Cost: O(levels of the chain) per file asked.
 */
import type { Follow } from './worldFollowState.ts'

/** Whether the file in slot `g` of `s`'s files lies in an HLOD 0 cell wished and waited for, not
 *  visible, an actor drawn over it. */
function underActor(s: Follow, g: number) {
  const at = s.files.cellOf(g),
    { cells } = s.world
  return at >= 0 && s.unshown.has(at) && s.ready.actorOver(at - (at % cells), at % cells)
}

/** Whether the file in slot `g` of `s`'s files, wished and loaded, stays hidden this sync. */
export function heldBack(s: Follow, g: number) {
  if (underActor(s, g)) return true
  if (!s.warmth.blocking) return false
  const key = s.files.keyOf(g)
  return !s.blockOn[key % s.instances]?.has(Math.floor(key / s.instances))
}

/** Whether the file in slot `g` (-1 for none) of `s`'s files is loaded and held back under the
 *  actor drawn over its HLOD 0 cell, which draws its area. */
export const fileHeld = (s: Follow, g: number) => g >= 0 && s.files.pending(g) && underActor(s, g)

/** Each placement of a file of `s` held back under an actor at the last sync, told to `visit`:
 *  what asks its pages while it waits for its cell, so that its sources show fine at the swap
 *  (`../../../frame/prepare/heldWarm.ts`). */
export function heldPlacements(s: Follow, visit: (w: number) => void) {
  s.files.heldSlots((g) => {
    if (underActor(s, g)) s.files.placementsIn(g, visit)
  })
}
