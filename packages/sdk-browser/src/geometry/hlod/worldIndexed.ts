/**
 * A WORLD OPENED ON ITS INDEX (docs/FORMAT.md, World HLOD, version 41): its table, the pages of its
 * index and its world actors' section, and no head: a cell's comes as the cell is held
 * (`worldHeads.ts`). Each is a range of the binary read through the queue, its digest checked there
 * before a word of it is decoded; the pages one level of the index lists are asked at once.
 *
 * Cost: a round trip a level of the index; held, the entries of the cells (`WorldRootsEntry`).
 */
import {
  readWorldActors,
  readWorldRootsHeader,
  readWorldRootsPage,
  type WorldRootsEntry,
  type WorldRootsHeader,
  type WorldRootsRange,
} from '../../../../sdk-core/src/manifest/worldRootsIndex.ts'
import {
  everyEntry,
  indexedWorldRoots,
} from '../../../../sdk-core/src/manifest/worldRootsIndexed.ts'
import { WORLD_HEADS_VERSION } from '../../../../sdk-core/src/manifest/worldRootsTable.ts'
import { streamBundleAddress } from '../../../../sdk-core/src/page/contracts.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import type { PageQueue } from '../streaming/types.ts'
import { createWorldHeads, type IndexedWorld } from './worldHeads.ts'
import { readWhole } from './worldRuns.ts'

/** Whether `bytes`, a `world-roots.table`, names its cells by an index, each with its head: its second
 *  word is its version. */
export const hasHeads = (bytes: Uint8Array) =>
  bytes.byteLength >= 8 &&
  new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true) >= WORLD_HEADS_VERSION

/** The entries of every cell of `header`'s world, its index read by `range`. */
async function readIndex(
  header: WorldRootsHeader,
  range: (at: WorldRootsRange) => Promise<Uint8Array>,
) {
  const entries: WorldRootsEntry[] = []
  for (let slots = header.slots; slots.length;) {
    const pages = await Promise.all(
      slots.map(async (slot) => readWorldRootsPage(await range(slot), slot, header)),
    )
    slots = pages.flatMap((page) => page.slots)
    for (const page of pages) appendAll(entries, page.entries)
  }
  return everyEntry(header, entries)
}

/** The world of `tableBytes` at `base`, its index and its world actors read through `queue` on
 *  `signal`: its heads, none read, and the bytes read. */
export async function openIndexedWorld(
  tableBytes: Uint8Array,
  base: string,
  queue: PageQueue,
  signal: AbortSignal,
) {
  const header = readWorldRootsHeader(tableBytes),
    url = new URL(header.payload.url, base).href
  let read = tableBytes.byteLength
  const range = async ({ offset, bytes, sha256 }: WorldRootsRange) => {
    const page = {
      ...{ url: streamBundleAddress(url, offset), bytes, sha256 },
      range: { file: url, offset },
    }
    const held = await readWhole(queue, page, signal)
    read += held.byteLength
    return held
  }
  const [entries, worldActors] = await Promise.all([
    readIndex(header, range),
    header.worldActors
      ? range(header.actors).then((bytes) => readWorldActors(bytes, header))
      : Promise.resolve([]),
  ])
  const table = indexedWorldRoots(header, entries, worldActors)
  const world: IndexedWorld = { header, entries, table, url }
  return { ...world, heads: createWorldHeads(world), read }
}
