import type { Imprint } from './imprintTypes.ts'
import type { SpanArray } from './spanArray.ts'

/**
 * IMPRINT SHARING: imprints that look alike — the same mesh with the same materials, the same face, the same
 * proportions (`Imprint.sharingId`) — are captured once. An imprint that needs a surface looks for one of
 * its kind whose coarsest level is at least as fine as it needs, and the capture copies that
 * imprint's texels, mirrored if the placement of one turned the width round and not the other's.
 * Each imprint still keeps its own pages, and its own light.
 *
 * The imprints of one kind are a list whose places are kept while others come and go, and an imprint's
 * place is `Imprint.sharingIndex`. The changes of an image are told at the end of the pass that
 * makes them, in the order of the sharing id, removals before additions of the same id, so that a
 * kind whose last imprint goes and whose first returns in one image keeps its list.
 */

/** An imprint of one kind that can be copied: its coarsest level, and whether its placement turned the
 *  width round. */
interface Sharer {
  readonly imprint: number
  readonly minResLevel: number
  readonly axisXFlipped: boolean
}

/** The imprints of one kind: a list whose places are kept, the place freed last the first reused. */
function createSharerList() {
  const items: (Sharer | undefined)[] = []
  const freed: number[] = []
  let count = 0
  // A data field kept up to date, never an accessor: one would make the list a dictionary.
  const sharing = {
    add(sharer: Sharer) {
      const at = freed.pop() ?? items.length
      items[at] = sharer
      sharing.empty = ++count === 0
      return at
    },
    remove(at: number) {
      items[at] = undefined
      freed.push(at)
      sharing.empty = --count === 0
    },
    /** Whether it holds none. */
    empty: true,
    /** The first in the list whose coarsest level is at least `resLevel`, if any. */
    find(resLevel: number) {
      for (const item of items) if (item !== undefined && resLevel <= item.minResLevel) return item
      return undefined
    },
  }
  return sharing
}

/** An imprint that left its list, or joined it, until the pass ends. */
interface Removal {
  readonly id: number
  readonly index: number
}
interface Addition extends Sharer {
  readonly id: number
}

/** The lists of imprints that may copy one another, by sharing id. */
type SharerLists = Map<number, ReturnType<typeof createSharerList>>

const byRemoval = (a: Removal, b: Removal) => a.id - b.id || a.index - b.index
/** The imprint with the finest coarsest level comes first among those of a kind. */
const byAddition = (a: Addition, b: Addition) =>
  a.id - b.id || b.minResLevel - a.minResLevel || a.imprint - b.imprint

/**
 * Takes the changes of the pass into the lists, and empties `removals` and `additions`: one kind
 * at a time, in the order of the ids, its removals before its additions; a kind with no imprint left
 * is forgotten.
 */
function flushChanges(
  lists: SharerLists,
  removals: Removal[],
  additions: Addition[],
  imprints: SpanArray<Imprint>,
) {
  removals.sort(byRemoval)
  additions.sort(byAddition)
  let r = 0,
    a = 0
  while (r < removals.length || a < additions.length) {
    const id = Math.min(
      r < removals.length ? removals[r].id : Infinity,
      a < additions.length ? additions[a].id : Infinity,
    )
    const list = lists.get(id) ?? createSharerList()
    while (r < removals.length && removals[r].id === id) list.remove(removals[r++].index)
    while (a < additions.length && additions[a].id === id) {
      const { imprint, minResLevel, axisXFlipped } = additions[a++]
      if (imprints.has(imprint))
        imprints.at(imprint).sharingIndex = list.add({ imprint, minResLevel, axisXFlipped })
    }
    if (list.empty) lists.delete(id)
    else lists.set(id, list)
  }
  removals.length = 0
  additions.length = 0
}

/** The lists of imprints that may copy one another, and the changes waiting. */
export function createImprintSharing() {
  const lists: SharerLists = new Map()
  const removals: Removal[] = []
  const additions: Addition[] = []
  return {
    /** An imprint of the kind `id` whose coarsest level is at least as fine as `resLevel`, if there is
     *  one (`id` -1 is none). */
    find(id: number, resLevel: number) {
      return id < 0 ? undefined : lists.get(id)?.find(resLevel)
    },
    /** The imprint `imprint` of the kind `id` has made its coarsest level `minResLevel`. */
    queueAddition(id: number, imprint: number, minResLevel: number, axisXFlipped: boolean) {
      additions.push({ id, imprint, minResLevel, axisXFlipped })
    },
    /** The imprint of the kind `id` at place `index` of its list lost its coarsest level. */
    queueRemoval(id: number, index: number) {
      removals.push({ id, index })
    },
    /** Takes the changes of the pass into the lists. */
    flush: (imprints: SpanArray<Imprint>) => flushChanges(lists, removals, additions, imprints),
    /** Forgets every list and every change waiting. */
    clear() {
      lists.clear()
      removals.length = 0
      additions.length = 0
    },
  }
}

/** The imprints that may copy one another. */
export type ImprintSharing = ReturnType<typeof createImprintSharing>
