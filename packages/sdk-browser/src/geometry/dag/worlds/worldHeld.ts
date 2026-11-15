/**
 * WHICH CELL FILES OF THE WORLD STAY HIDDEN (`worldFiles.ts`, `settle`): one whose HLOD 0 cell,
 * wished and waited for, is not visible and has an actor drawn over it — the distance rule's own,
 * built and resident (`worldReady.ts`, `actorOver`) —, which stands for every file of the cell: the
 * file shows in the sync its cell turns visible (`worldFollow.ts`), its area drawn by that actor
 * meanwhile. The rule holds both ways: a file shown before that actor came — its
 * roots landing after the file's, the HLOD actors on again — is hidden again in the sync it comes;
 * so every file shown in a cell that waits is asked again at each sync (`FILE_HOLD.watched`). And,
 * while a load blocks on slow streaming, a file not shown yet the load does not wait for. A load
 * waits for a file held under an actor as for any file not shown
 * (`../../partition/slowStreaming.ts`): the cells swap during the block, the file shows with its
 * cell, and the first image after the block draws its sources, not that actor. Where no actor is
 * drawn over its cell, a file loaded shows: held, nothing would draw there.
 *
 * Cost: O(levels of the chain) per file asked.
 */
import type { Follow } from './worldFollowState.ts'
import { FILE_HOLD } from './worldFileState.ts'

/** Whether HLOD 0 cell slot `at` (-1 for none) of `s` is wished and waited for, not visible, an
 *  actor drawn over it. */
function underActor(s: Follow, at: number) {
  const { cells } = s.world
  return at >= 0 && s.unshown.has(at) && s.ready.actorOver(at - (at % cells), at % cells)
}

/** Whether the file in slot `g` of `s`'s files, not shown yet, stays hidden while a load blocks on
 *  slow streaming: one the load does not wait for. */
function blockHolds(s: Follow, g: number) {
  if (!s.warmth.blocking) return false
  const key = s.files.keyOf(g)
  return !s.blockOn[key % s.instances]?.has(Math.floor(key / s.instances))
}

/** What the file in slot `g` of `s`'s files, wished — `shown`, or loaded —, does this sync
 *  (`FILE_HOLD`): hidden under the actor drawn over its HLOD 0 cell — held back, or hidden again —,
 *  or, not shown yet, while a load blocks on files it does not wait for; else shown, asked again
 *  at the next sync while its cell waits for its swap. */
export function heldBack(s: Follow, g: number, shown: boolean) {
  const at = s.files.cellOf(g)
  if (underActor(s, at) || (!shown && blockHolds(s, g))) return FILE_HOLD.held
  return at >= 0 && s.unshown.has(at) ? FILE_HOLD.watched : FILE_HOLD.shows
}

/** Whether the file in slot `g` of `s`'s files is loaded and held back under the actor drawn over
 *  its HLOD 0 cell, which draws its area. */
const fileHeld = (s: Follow, g: number) => s.files.pending(g) && underActor(s, s.files.cellOf(g))

/** Each placement of a file of `s` held back under an actor, as it stands, told to `visit`: what
 *  asks its pages while it waits for its cell, so that its sources show fine at the swap
 *  (`../../../frame/prepare/heldWarm.ts`). The files watched at the last sync are the ones read. */
export function heldPlacements(s: Follow, visit: (w: number) => void) {
  s.files.watchedSlots((g) => {
    if (fileHeld(s, g)) s.files.placementsIn(g, visit)
  })
}
