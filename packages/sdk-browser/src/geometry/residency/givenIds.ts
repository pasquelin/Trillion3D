/**
 * THE NUMBERS A TABLE GIVES BACK AND TAKES AGAIN: the residency's keys (`../rows/page/pageTracking.ts`),
 * its streaming pages (`pageUnits.ts`) and the request ranks (`../selection/requests.ts`,
 * `rankPageRequests`) are dense numbers, each indexing tables of their own. A compaction of the
 * catalogue gives back those no record names any more (`../../placement/ranks/compactKeys.ts`): a
 * new entry takes the lowest given back before the next number, and those given back at the end
 * of the table are dropped with their entries — a session that adds and removes sources for a long
 * time holds the numbers of what it draws, never one per entry it ever drew.
 */
export function createGivenIds() {
  /** The numbers given back inside the table, the lowest last. */
  const given: number[] = []
  return {
    /** The number an entry joining a table `length` long takes. */
    take: (length: number) => given.pop() ?? length,
    /** `ids` given back — numbers of the table no entry holds any more —, of a table `length`
     *  long: the length it keeps, those given back at its end dropped. */
    give(ids: readonly number[], length: number) {
      if (!ids.length) return length
      const held = new Set(given)
      for (const id of ids) held.add(id)
      while (length > 0 && held.delete(length - 1)) length--
      given.length = 0
      for (const id of held) given.push(id)
      given.sort((a, b) => b - a)
      return length
    },
  }
}

export type GivenIds = ReturnType<typeof createGivenIds>
