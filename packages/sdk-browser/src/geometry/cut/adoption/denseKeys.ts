import { createSparseInts } from '../sparseInts.ts'
import { resized } from '../../../../../math/src/sequence/resized.ts'
import { createChangedRuns, type ChangedRuns } from '../../residency/ranges.ts'
import type { Ints } from '../../../wasm/arenaInts.ts'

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
 * caller can keep the records beside the keys without a second index; `words`, once a caller hands
 * one, is a list of integers riding along the same way — a word an added member brings, moved with
 * it —, which a kernel reads where it lives (`../../residency/sets.ts`).
 */
export type DenseKeySet = ReturnType<typeof createDenseKeySet>

/** Integers beside the members, entry `i` belonging to `list[i]`: their list, and their count. */
export type KeyWords = { ints: Ints; count: number }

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
    /** The words riding beside the members (`KeyWords`): none until a caller hands them. */
    words: null as KeyWords | null,
    /** True when the key was not a member yet; `value` fills the mirror entry beside it, `word` the
     *  words' — given room first, so a refusal leaves the set as it was. */
    add(key: number, value?: unknown, word = 0) {
      if (rank.get(key) !== 0) return false
      const words = keys.words
      words?.ints.fit(count + 1, count)
      if (count === list.length) keys.list = list = resized(list, count + 1)
      rank.set(key, count + 1)
      list[count] = key
      placeBeside(mirror, words, count, value, word)
      keys.count = ++count
      if (mirror) mirror.length = count
      keys.byteLength = rank.byteLength + list.byteLength
      return true
    },
    /** True when the key was a member; the last member takes its place in `list`, the mirror and
     *  the words. */
    remove(key: number) {
      const index = rank.set(key, 0) - 1
      if (index < 0) return false
      const last = list[--count]
      keys.count = count
      if (index !== count) {
        list[index] = last
        rank.set(last, index + 1)
      }
      fillBeside(mirror, keys.words, index, count)
      keys.byteLength = rank.byteLength + list.byteLength
      return true
    },
    clear() {
      rank.clear()
      keys.count = count = 0
      keys.byteLength = rank.byteLength + list.byteLength
      if (mirror) mirror.length = 0
      if (keys.words) keys.words.count = 0
    },
    /** Every member renumbered by `of` where it stands (`renumberMembers`). */
    renumber: (of: (key: number) => number): void => renumberMembers(keys, rank, of),
  }
  return keys
}

/** Every member of `keys` renumbered by `of` where it stands, its rank in `rank` with it, those it
 *  names -1 removed as `remove` removes one: a compaction of the keys
 *  (`../../../placement/ranks/rankMap.ts`). */
function renumberMembers(
  keys: DenseKeySet,
  rank: ReturnType<typeof createSparseInts>,
  of: (key: number) => number,
) {
  const { list } = keys
  for (let i = keys.count - 1; i >= 0; i--) if (of(list[i]) < 0) keys.remove(list[i])
  rank.clear()
  for (let i = 0; i < keys.count; i++) rank.set((list[i] = of(list[i])), i + 1)
  keys.byteLength = rank.byteLength + list.byteLength
}

/** What an added member brings beside it at `at`, the list's last place: `value` into the mirror,
 *  `word` into the words, which count it (`DenseKeySet.add`). */
function placeBeside(
  mirror: unknown[] | undefined,
  words: KeyWords | null,
  at: number,
  value: unknown,
  word: number,
) {
  if (mirror) mirror[at] = value
  if (words) {
    words.ints.view[at] = word
    words.count = at + 1
  }
}

/** The mirror's and the words' entry at `count`, the last member's, moved into the place `index` a
 *  removal left, both cut to `count` (`DenseKeySet.remove`). */
function fillBeside(
  mirror: unknown[] | undefined,
  words: KeyWords | null,
  index: number,
  count: number,
) {
  if (mirror) {
    mirror[index] = mirror[count]
    mirror.length = count
  }
  if (words) {
    const view = words.ints.view
    view[index] = view[count]
    words.count = count
  }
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
