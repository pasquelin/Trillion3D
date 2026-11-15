/**
 * WHICH CELL FILES OF THE WORLD STAY HIDDEN, LOADED (`worldFiles.ts`, `settle`): while a load blocks
 * on slow streaming, one it does not wait for; else one whose HLOD 0 cell, wished and waited for,
 * is not visible and has an actor drawn over it — the distance rule's own, built and resident
 * (`worldReady.ts`, `actorOver`) —, which stands for every file of the cell: the file shows in the
 * sync its cell turns visible (`worldFollow.ts`). Where no actor is drawn over its cell, a file
 * loaded shows: held, nothing would draw there.
 *
 * Cost: O(levels of the chain) per file asked.
 */
import type { Follow } from './worldFollowState.ts'

/** Whether the file in slot `g` of `s`'s files, wished and loaded, stays hidden this sync. */
export function heldBack(s: Follow, g: number) {
  const { files, instances, unshown } = s
  if (s.warmth.blocking) {
    const key = files.keyOf(g)
    return !s.blockOn[key % instances]?.has(Math.floor(key / instances))
  }
  const at = files.cellOf(g),
    { cells } = s.world
  return at >= 0 && unshown.has(at) && s.ready.actorOver(at - (at % cells), at % cells)
}
