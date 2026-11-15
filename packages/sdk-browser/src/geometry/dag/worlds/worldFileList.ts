/**
 * THE PLACEMENTS OF EACH CELL FILE OF THE WORLD (`worldFiles.ts`): per file slot, its placements,
 * one list threaded through the placement slots — a placement lies in one file at most —, walked
 * for the files held back under an actor (`worldHeld.ts`), whose placements ask their pages
 * meanwhile (`../../../frame/prepare/heldWarm.ts`).
 *
 * Cost: O(1) a placement joining or leaving, O(placements of the file) a walk.
 */

/** The lists of `fileSlots` file slots over `placementSlots` placement slots, all empty. */
export function createFileList(fileSlots: number, placementSlots: number) {
  const first = new Int32Array(fileSlots).fill(-1),
    next = new Int32Array(placementSlots).fill(-1),
    prev = new Int32Array(placementSlots).fill(-1)
  return {
    /** Placement `w` joins file slot `g`'s list. */
    add(g: number, w: number) {
      prev[w] = -1
      next[w] = first[g]
      if (first[g] >= 0) prev[first[g]] = w
      first[g] = w
    },
    /** Placement `w` leaves file slot `g`'s list. */
    remove(g: number, w: number) {
      if (prev[w] >= 0) next[prev[w]] = next[w]
      else first[g] = next[w]
      if (next[w] >= 0) prev[next[w]] = prev[w]
      next[w] = prev[w] = -1
    },
    /** Each placement of file slot `g`, told to `visit`. */
    each(g: number, visit: (w: number) => void) {
      for (let w = first[g]; w >= 0; w = next[w]) visit(w)
    },
    /** Bytes of its host tables. */
    get byteLength() {
      return first.byteLength + next.byteLength + prev.byteLength
    },
  }
}
