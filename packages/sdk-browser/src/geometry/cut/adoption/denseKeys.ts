import { createSparseInts } from '../sparseInts.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'
import { createChangedRuns, type ChangedRuns } from '../../residency/ranges.ts'

/**
 * Membership over integer keys, with the members listed densely in a typed array. Testing, adding
 * and removing are each a lookup and a handful of array writes — which is what lets the residency
 * path carry a set from one image to the next instead of rebuilding it, and what makes "no page
 * changed" cost nothing at all.
 *
 * Both tables follow the members, never the key range: the rank of a member is held
 * in a sparse map (`../sparseInts.ts`), and the list doubles when it fills. `list` is
 * therefore read through the set each time, never kept.
 *
 * A removal swaps the last member into the hole, so the listing order is the caller's history, never
 * a sort. An optional `mirror` array rides along: entry `i` of the mirror belongs to `list[i]`, so a
 * caller can keep the records beside the keys without a second index.
 */
export type DenseKeySet = ReturnType<typeof createDenseKeySet>

export function createDenseKeySet(mirror?: unknown[]) {
  /** Member rank plus one: an absent key reads 0. */
  const rank = createSparseInts()
  let list = new Int32Array(8),
    count = 0
  // Data fields kept up to date, never an accessor: one would make the set a dictionary.
  const keys = {
    list,
    count: 0,
    /** Bytes of the rank map and the list. */
    byteLength: rank.byteLength + list.byteLength,
    has: (key: number) => rank.get(key) !== 0,
    /** Where `key` stands in `list`, -1 when it is no member: the place a `remove` fills with the
     *  last member. */
    indexOf: (key: number) => rank.get(key) - 1,
    /** True when the key was not a member yet; `value` fills the mirror entry beside it. */
    add(key: number, value?: unknown) {
      if (rank.get(key) !== 0) return false
      if (count === list.length) keys.list = list = resized(list, count + 1)
      rank.set(key, count + 1)
      list[count] = key
      if (mirror) mirror[count] = value
      keys.count = ++count
      if (mirror) mirror.length = count
      keys.byteLength = rank.byteLength + list.byteLength
      return true
    },
    /** True when the key was a member; the last member takes its place in `list` and the mirror. */
    remove(key: number) {
      const index = rank.set(key, 0) - 1
      if (index < 0) return false
      const last = list[--count]
      keys.count = count
      if (index !== count) {
        list[index] = last
        rank.set(last, index + 1)
      }
      if (mirror) {
        mirror[index] = mirror[count]
        mirror.length = count
      }
      keys.byteLength = rank.byteLength + list.byteLength
      return true
    },
    clear() {
      rank.clear()
      keys.count = count = 0
      keys.byteLength = rank.byteLength + list.byteLength
      if (mirror) mirror.length = 0
    },
  }
  return keys
}

/** Keys listed densely for a GPU list read a thread a key, with the places of the list written
 *  since it last went up: the composition's roots and rows (`../../../placement/compose/composedRows.ts`),
 *  the placement tree's members drawn whatever the view (`../../dag/placement/placementTree.ts`). */
export type MirroredKeys = { set: DenseKeySet; moves: ChangedRuns }

export const createMirroredKeys = (): MirroredKeys => ({
  set: createDenseKeySet(),
  moves: createChangedRuns(),
})

/** `key` in `keys` or out of it, as `inside` says: the places of the list it wrote are noted. A
 *  removal fills its place with the last key. */
export function mirrorKey(keys: MirroredKeys, key: number, inside: boolean) {
  const { set, moves } = keys
  if (inside) {
    if (set.add(key)) moves.mark(set.count - 1)
    return
  }
  const at = set.indexOf(key)
  if (at < 0) return
  set.remove(key)
  if (at < set.count) moves.mark(at)
}

/** The places of `keys`' list written since the last take that the list still holds, increasing:
 *  a view the next take overwrites. */
export function takeMirrored(keys: MirroredKeys) {
  const sorted = keys.moves.take()
  let held = sorted.length
  while (held && sorted[held - 1] >= keys.set.count) held--
  return sorted.subarray(0, held)
}

/** `keys`' list as words, the source a run writer sends the places of (`writeRanges`). */
export const mirroredWords = ({ set }: MirroredKeys) =>
  new Uint32Array(set.list.buffer, set.list.byteOffset, set.list.length)
