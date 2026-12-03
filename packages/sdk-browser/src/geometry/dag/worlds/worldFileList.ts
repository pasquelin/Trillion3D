/**
 * THE PLACEMENTS OF EACH CELL FILE OF THE WORLD, AND THE FILES OF EACH HLOD 0 CELL
 * (`worldFiles.ts`): per file slot, its placements, one list threaded through the placement slots
 * — a placement lies in one file at most —, walked for the files held back under an actor
 * (`worldHeld.ts`), whose placements ask their pages meanwhile
 * (`../../../frame/prepare/heldWarm.ts`); per HLOD 0 cell slot, its files, one list threaded
 * through the file slots — a file lies in one cell at most —, walked as the cell starts or stops
 * waiting for its swap, an actor then coming over its files or leaving them (`markCell`).
 *
 * Cost: O(1) a placement or a file joining or leaving, O(what the list holds) a walk.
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

/** The HLOD 0 cell slot each of `fileSlots` file slots lies in, of `cellSlots` cell slots, and the
 *  files of each cell: none at first. */
export function createCellFiles(cellSlots: number, fileSlots: number) {
  const cellOf = new Int32Array(fileSlots).fill(-1),
    files = createFileList(cellSlots, fileSlots)
  return {
    /** The HLOD 0 cell slot file slot `g` lies in, -1 for none. */
    of: (g: number) => cellOf[g],
    /** File slot `g` lies in HLOD 0 cell slot `at` from now on, -1 for none. */
    set(g: number, at: number) {
      if (cellOf[g] === at) return
      if (cellOf[g] >= 0) files.remove(cellOf[g], g)
      if (at >= 0) files.add(at, g)
      cellOf[g] = at
    },
    /** Each file slot of HLOD 0 cell slot `at`, told to `visit`. */
    each: (at: number, visit: (g: number) => void) => files.each(at, visit),
    /** Bytes of its host tables. */
    get byteLength() {
      return cellOf.byteLength + files.byteLength
    },
  }
}
