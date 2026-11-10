import type { PageRec } from '../../geometry/selection/types.ts'
import { awaitsPageBytes, pageAddress } from '../../geometry/rows/page/pageSlots.ts'

// Two walks of the page catalogue, done once at load: the page table by address and the texture
// diagnostic counters.

/**
 * Index bytes of each page, seen as bytes, by cluster address.
 *
 * Twelve placements of the same object share their cluster addresses: a "one page per address" table
 * cannot say which one holds the bytes at the moment the cache asks. The table is therefore held by
 * address, set at load from already-served pages, completed on every arrival and cleared on every
 * drop — one view per cluster, never a copy.
 */
export function indexSourceBytes(
  allPages: readonly PageRec[],
  /** The table the pages' bytes join: a new one at the open. */
  sourceBytes = new Map<string, Uint8Array>(),
) {
  for (const page of allPages) {
    const bytes = pageSourceBytes(page)
    if (bytes) sourceBytes.set(pageAddress(page), bytes)
  }
  return sourceBytes
}

/** Each of `pages` that waits for the bytes `sourceBytes` holds at its address takes them: a record
 *  that joins once its page arrived — another source of its primitive drew it — is handed them as
 *  that arrival handed every record of the page (`pageApi.ts`, `acceptPage`). */
export function takeHeldBytes(
  pages: readonly PageRec[],
  sourceBytes: ReadonlyMap<string, Uint8Array>,
) {
  for (const page of pages) {
    const bytes = awaitsPageBytes(page) ? sourceBytes.get(pageAddress(page)) : undefined
    if (!bytes) continue
    page.array = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4)
    page.indexBytes = bytes.byteLength
  }
}

/** Index bytes of a page, seen as bytes, or `undefined` until it has some. */
function pageSourceBytes(rec: PageRec | undefined) {
  const array = rec?.array
  return array && new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
}

/**
 * The three numbers the texture diagnostic publishes, taken in one walk: a `map` of all pages and two
 * copies of the geometry table were allocated just to read them.
 */
export function materialsAndTangentsCount(
  allPages: readonly PageRec[],
  geometryBlocks: ReadonlyMap<unknown, { hasTangent: boolean }>,
) {
  const materials = new Set<PageRec['material']>()
  for (const page of allPages) materials.add(page.material)
  let geometryWithTangents = 0,
    geometryWithoutTangents = 0
  for (const block of geometryBlocks.values())
    if (block.hasTangent) geometryWithTangents++
    else geometryWithoutTangents++
  return { materials: materials.size, geometryWithTangents, geometryWithoutTangents }
}
