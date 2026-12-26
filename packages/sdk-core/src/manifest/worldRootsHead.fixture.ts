// The world the compiler states by hand (`hlod/chain/tests/stated.rs`), as it writes it: its files of
// version 40, one DAG over the world, kept as they were the day the heads replaced them, and its
// files of version 41, which the compiler's own test holds to what it writes now.
import { appendAll } from '../../../math/src/sequence/lists.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WORLD_ROOTS_BIN, WORLD_ROOTS_DAG, WORLD_ROOTS_FILE } from './worldRoots.ts'
import {
  readWorldRootsHeader,
  readWorldRootsPage,
  type WorldRootsEntry,
  type WorldRootsRange,
  type WorldRootsSlot,
} from './worldRootsIndex.ts'

const FOLDER = join(import.meta.dirname, '../../../../tests/fixtures/world-roots')

const cooked = (version: number, file: string) =>
  new Uint8Array(readFileSync(join(FOLDER, `v${version}`, file)))

/** The stated world's files of version 40. */
export const sharedWorld = () => ({
  table: cooked(40, WORLD_ROOTS_FILE),
  dag: cooked(40, WORLD_ROOTS_DAG),
  bin: cooked(40, WORLD_ROOTS_BIN),
})

/** Its files of version 41, its index walked: the header, every slot met, each page with the
 *  entries it lists, and the entry of every cell by its rank; `bytesOf` a range of the binary. */
export function headWorld() {
  const table = cooked(41, WORLD_ROOTS_FILE),
    bin = cooked(41, WORLD_ROOTS_BIN)
  const header = readWorldRootsHeader(table)
  const bytesOf = ({ offset, bytes }: Pick<WorldRootsRange, 'offset' | 'bytes'>) =>
    bin.slice(offset, offset + bytes)
  const slots = [...header.slots],
    pages: { slot: WorldRootsSlot; entries: WorldRootsEntry[] }[] = [],
    entries: WorldRootsEntry[] = []
  for (let at = 0; at < slots.length; at++) {
    const page = readWorldRootsPage(bytesOf(slots[at]), slots[at], header)
    appendAll(slots, page.slots)
    pages.push({ slot: slots[at], entries: page.entries })
    for (const entry of page.entries) entries[entry.cell] = entry
  }
  return { table, bin, header, slots, pages, entries, bytesOf }
}
