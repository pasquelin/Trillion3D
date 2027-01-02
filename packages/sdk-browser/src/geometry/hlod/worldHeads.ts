/**
 * THE HEADS OF THE HLOD CELLS (docs/FORMAT.md, World HLOD, version 41): what a cell's actor is made
 * of, read with the cell and let go with it.
 *
 * A head is one range of the world's binary: the cell's records, its rows and the bundles of its
 * actor's roots, end to end. It is one page of the session's queue, in the heads' lane
 * (`StreamPage.head`), checked against its digest before a word of it is decoded; what it holds — its
 * rows, its root bundles and their pages — is served as slices of that one read, and its finer
 * bundles are pages of their own, named once its records say where they lie. While its head is in,
 * a cell's bundles are in the world's table (`WorldRoots.bundles`), by the ranks its index gives
 * them (`indexedWorldRoots`); who draws the actor keeps the head till it is done with it (`keep`).
 *
 * Cost: a read, a decode and O(its bundles and pages) entries a cell; held, the records of the cells
 * kept and a rank a bundle of the world. Nothing per frame.
 */
import type { WorldRoots } from '../../../../sdk-core/src/manifest/worldRoots.ts'
import {
  CELL_CLUSTER,
  type WorldRootsCell,
} from '../../../../sdk-core/src/manifest/worldRootsCell.ts'
import { readWorldRootsHead } from '../../../../sdk-core/src/manifest/worldRootsHead.ts'
import type {
  WorldRootsEntry,
  WorldRootsHeader,
} from '../../../../sdk-core/src/manifest/worldRootsIndex.ts'
import {
  geometryPageAddress,
  streamBundleAddress,
} from '../../../../sdk-core/src/page/contracts.ts'
import { countBy } from '../../../../math/src/sequence/counts.ts'
import type { StreamPage } from '../streaming/types.ts'

/** What an indexed world's heads are read by: its header, its cells' entries by rank, its table
 *  (`indexedWorldRoots`) and its binary's resolved `url`. */
export type IndexedWorld = {
  header: WorldRootsHeader
  entries: readonly WorldRootsEntry[]
  table: WorldRoots
  url: string
}

/** The pages of `cell`, whose head is `head` of the binary at `url`: its bundles and their pages,
 *  each lying in the head a slice of it, every other a range of its own. */
function pagesOfHead(
  cell: WorldRootsCell,
  { offset: start, bytes }: WorldRootsEntry['head'],
  url: string,
) {
  const { words } = cell.clusters,
    { words: W, offset: OFFSET, page: PAGE } = CELL_CLUSTER,
    head = streamBundleAddress(url, start)
  const pages: StreamPage[] = []
  let cluster = 0
  for (const { offset, bytes: size, sha256, count } of cell.bundles) {
    const own = streamBundleAddress(url, offset),
      inHead = offset < start + bytes
    if (size > 0)
      pages.push({
        ...{ url: own, bytes: size, sha256 },
        ...(inHead
          ? { bundle: { url: head, offset: offset - start } }
          : { range: { file: url, offset } }),
      })
    for (const end = cluster + count; cluster < end; cluster++) {
      const at = words[W * cluster + OFFSET]
      pages.push({
        ...{ url: geometryPageAddress(url, offset + at), bytes: words[W * cluster + PAGE], sha256 },
        bundle: inHead ? { url: head, offset: offset + at - start } : { url: own, offset: at },
      })
    }
  }
  return pages
}

/** The heads in: each cell's records and pages, its bundles in the world's table meanwhile. */
function createLanded({ header, entries, table, url }: IndexedWorld) {
  const landed = new Map<number, { cell: WorldRootsCell; pages: StreamPage[] }>(),
    recordBytes = { standing: 0, read: 0 }
  let dropped: ((cell: number) => void) | undefined
  return {
    /** Each head that goes is told `told`: what the world's DAG made of its records goes too. */
    onDrop: (told: (cell: number) => void) => void (dropped = told),
    /** The bytes of the heads' records: those in, and all read. */
    recordBytes: recordBytes as Readonly<typeof recordBytes>,
    /** The records of `cell`, none while its head is not in. */
    at: (cell: number) => landed.get(cell)?.cell,
    pages: () => [...landed.values()].flatMap(({ pages }) => pages),
    /** `cell`'s head is in, `bytes`, checked by the queue that read them: its bundles take their
     *  places in the table. The pages it brings the catalogue. */
    land(cell: number, bytes: Uint8Array) {
      const known = landed.get(cell)
      if (known) return known.pages
      const records = readWorldRootsHead(bytes, entries[cell], header),
        pages = pagesOfHead(records, entries[cell].head, url)
      records.bundleRanks.forEach((rank, k) => (table.bundles[rank] = records.bundles[k]))
      landed.set(cell, { cell: records, pages })
      recordBytes.standing += entries[cell].recordBytes
      recordBytes.read += entries[cell].recordBytes
      return pages
    },
    /** `cell`'s head is let go: the names of the pages it brought, none when it was not in. */
    drop(cell: number): string[] {
      const gone = landed.get(cell)
      if (!gone) return []
      landed.delete(cell)
      recordBytes.standing -= entries[cell].recordBytes
      for (const rank of gone.cell.bundleRanks) delete table.bundles[rank]
      dropped?.(cell)
      return gone.pages.map((page) => page.url)
    },
  }
}

/** The heads of `world`'s cells, none read yet. */
export function createWorldHeads(world: IndexedWorld) {
  const { entries, table, url } = world,
    { drop, pages, ...landed } = createLanded(world),
    keeps = new Map<number, number>()
  /** The cell of each bundle of the world. */
  const cellOf = new Int32Array(table.bundles.length)
  let first = 0
  for (const { cell, bundles } of entries) cellOf.fill(cell, first, (first += bundles))
  const addressOf = (cell: number) => streamBundleAddress(url, entries[cell].head.offset)
  return {
    ...landed,
    /** The catalogue name of `cell`'s head. */
    addressOf,
    /** The cell of bundle `bundle`. */
    cellOf: (bundle: number) => cellOf[bundle],
    /** The catalogue name of what holds bundle `bundle` in the page cache: its head's, or its own. */
    holderOf(bundle: number) {
      const { head } = entries[cellOf[bundle]],
        { offset } = table.bundles[bundle]
      return streamBundleAddress(url, offset < head.offset + head.bytes ? head.offset : offset)
    },
    /** The catalogue's entries of the world now: every head an actor stands in, and the pages of
     *  those in. */
    pages: (): StreamPage[] => [
      ...entries
        .filter(({ bundles }) => bundles > 0)
        .map(({ cell, head: { offset, bytes, sha256 } }) => ({
          ...{ url: addressOf(cell), bytes, sha256, head: true },
          range: { file: url, offset },
        })),
      ...pages(),
    ],
    /** `cell`'s head is kept, read or on its way, till what this gives is called, once: the names of
     *  the pages the catalogue holds no more, those of a head no other keep holds. */
    keep(cell: number) {
      countBy(keeps, cell, 1)
      let kept = true
      return (): string[] => {
        if (!kept) return []
        kept = false
        return countBy(keeps, cell, -1) > 0 ? [] : drop(cell)
      }
    },
  }
}

export type WorldHeads = ReturnType<typeof createWorldHeads>
