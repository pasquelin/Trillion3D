/**
 * THE RANKS OF A RECORD'S PLACEMENTS: each placement of a compiled model holds a run of
 * consecutive ranks — one for a placement (`placeModel`), as many as its copies for a model's
 * instances (`modelInstances.ts`) —, its rows in every source of the record. Rank 0 is the model
 * the manifest was read for. A run given back is taken again before a new rank is made, the last
 * given back first, so that rows are never grown for placements no longer standing; a run a later
 * placement holds whole is taken from its end, the rest kept.
 */
export class PlacementRanks {
  /** The last rank made: 0 is the model the manifest was read for. */
  #last = 0
  /** The runs given back, first rank then length, in the order they were given. */
  readonly #freed: number[] = []
  /** The first of `count` consecutive ranks a placement takes: the end of the last run given back
   *  that holds them, else new ones past every rank made. */
  take(count: number) {
    const freed = this.#freed
    // No rank held: none taken, none made.
    if (count <= 0) return this.#last + 1
    for (let at = freed.length - 2; at >= 0; at -= 2) {
      const first = freed[at]!,
        held = freed[at + 1]!
      if (held < count) continue
      if (held === count) freed.splice(at, 2)
      else freed[at + 1] = held - count
      return first + held - count
    }
    const first = this.#last + 1
    this.#last += count
    return first
  }
  /** The `count` ranks from `first` a placement gone for good held are free again. */
  give(first: number, count: number) {
    if (count > 0) this.#freed.push(first, count)
  }
}
