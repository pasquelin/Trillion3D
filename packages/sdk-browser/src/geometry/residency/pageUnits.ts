import type { PageRec } from '../selection/types.ts'
import { pageUnit } from '../rows/page/pageSlots.ts'
import { createGivenIds } from './givenIds.ts'

/** What a streaming page given back holds: no key, no record. */
const NO_KEYS: readonly number[] = Object.freeze([])
const NO_RECORDS: readonly PageRec[] = Object.freeze([])

/** The streaming pages by number: each key's, each one's keys and records, its name in `numbers`
 *  (`''` for a number given back), the numbers given back and those given back since the last
 *  `fit`. */
type Units = {
  unitOfKey: number[]
  keysOf: (readonly number[])[]
  recordsOf: (readonly PageRec[])[]
  numbers: Map<string, number>
  names: string[]
  given: ReturnType<typeof createGivenIds>
  gone: number[]
}

/** Files key `key`, `page`'s address, in its streaming page: a new one takes a number given back
 *  first, with lists of its own — never those of the page the number was before (`queueHold.ts`). */
function fileKey(u: Units, key: number, page: PageRec) {
  const { unit: name } = pageUnit(page)
  let unit = u.numbers.get(name)
  if (unit === undefined) {
    unit = u.given.take(u.keysOf.length)
    u.numbers.set(name, unit)
    u.names[unit] = name
    u.keysOf[unit] = []
    u.recordsOf[unit] = []
  }
  u.unitOfKey[key] = unit
  ;(u.keysOf[unit] as number[]).push(key)
  ;(u.recordsOf[unit] as PageRec[]).push(page)
}

/** The entries of `unit` `kept` keeps — with the record it gives, beside their key, in the order
 *  filed —, the others dropped, in lists of their own where any moved (what was read of the old
 *  ones is read again: `queueHold.ts`); a unit that keeps none gives its number back. Whether it
 *  keeps any. */
function keepEntries(
  u: Units,
  unit: number,
  kept: (key: number, page: PageRec) => PageRec | undefined,
) {
  const keys = u.keysOf[unit],
    records = u.recordsOf[unit]
  let moved = false
  for (let at = 0; !moved && at < keys.length; at++)
    moved = kept(keys[at], records[at]) !== records[at]
  if (!moved) return true
  const heldKeys: number[] = [],
    heldRecords: PageRec[] = []
  for (let at = 0; at < keys.length; at++) {
    const page = kept(keys[at], records[at])
    if (!page) continue
    heldKeys.push(keys[at])
    heldRecords.push(page)
  }
  if (heldKeys.length) {
    u.keysOf[unit] = heldKeys
    u.recordsOf[unit] = heldRecords
    return true
  }
  u.numbers.delete(u.names[unit])
  u.names[unit] = ''
  u.keysOf[unit] = NO_KEYS
  u.recordsOf[unit] = NO_RECORDS
  u.gone.push(unit)
  return false
}

/** The numbers given back since taken again from now on, those at the end dropped; the keys past
 *  `keys`, given back by the catalogue, with them. */
function fitUnits(u: Units, keys: number) {
  u.unitOfKey.length = Math.min(u.unitOfKey.length, keys)
  const count = u.given.give(u.gone, u.keysOf.length)
  u.gone.length = 0
  u.keysOf.length = u.recordsOf.length = u.names.length = count
}

/**
 * THE STREAMING PAGES OF THE CATALOGUE, by number: the unit the residency requests, starts,
 * installs, keeps and gives up (`./queue.ts`), as the geometry pool places one in one slot
 * (`../pages/pool/placement.ts`) — a compiled streaming page, 128 KiB at most
 * (`asset-compiler-rust/src/compiler/pages/bundles.rs`), or a page alone where the cache gives it
 * none (`pageUnit`). Each holds the keys of its addresses (`../rows/page/pageTracking.ts`) and a
 * record of each, the first filed, in the order filed; a unit keeps its number for as long as one
 * of its addresses is the catalogue's. A compaction of the catalogue drops the keys no record names
 * any more, and a record let go for good where one that stays reads its address (`keep`): a unit
 * none of whose keys stays gives its number back (`./givenIds.ts`), which the next one filed takes.
 */
export function createPageUnits() {
  const u: Units = {
    unitOfKey: [],
    keysOf: [],
    recordsOf: [],
    numbers: new Map(),
    names: [],
    given: createGivenIds(),
    gone: [],
  }
  return {
    /** Files key `key`, `page`'s address, in its streaming page. */
    file: (key: number, page: PageRec) => fileKey(u, key, page),
    /** The streaming page key `key` lies in. */
    of: (key: number) => u.unitOfKey[key],
    /** The keys of streaming page `unit`, in the order filed. */
    keys: (unit: number): readonly number[] => u.keysOf[unit],
    /** The record of each key of `unit`, beside it. */
    records: (unit: number): readonly PageRec[] => u.recordsOf[unit],
    /** Streaming pages numbered. */
    get count() {
      return u.keysOf.length
    },
    /** The entries of `unit` `kept` keeps (`keepEntries`): whether it keeps any. */
    keep: (unit: number, kept: (key: number, page: PageRec) => PageRec | undefined) =>
      keepEntries(u, unit, kept),
    /** The numbers given back taken again from now on, the keys past `keys` dropped (`fitUnits`). */
    fit: (keys: number) => fitUnits(u, keys),
  }
}

export type PageUnits = ReturnType<typeof createPageUnits>
