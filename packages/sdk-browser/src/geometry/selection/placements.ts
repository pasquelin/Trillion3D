// A page record carries no placement value of its own: its world, its instance-buffer
// row and its winding are those of its root. One record serves every placement of its primitive, so
// an instance — a (placement, page) pair — is named by its packed rank, never by the record alone.
import type { MatrixElements } from '../../session/host/matrixElements.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { bucketsOf, lastAtMostIn } from '../../../../math/src/scalar/search.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'

/** What a reader takes of the roots, by rank: their worlds. */
export type Placements = readonly { readonly world: MatrixElements; readonly reach?: number }[]

/** The root of rank `rank` in `roots`. */
export function rootOf<R>(roots: readonly R[], rank: number): R {
  const root = roots[rank]
  if (root === undefined) throw new Error('PAGE_PLACEMENT_MISSING')
  return root
}

/** The ranks one bucket of `PlacementIndex.bucketRoot` covers, as a power of two: one table word
 *  each, a sixteenth of a word a rank, and the scan behind a bucket's word crosses only the roots
 *  that begin inside it. */
const PLACEMENT_BUCKET_SHIFT = 4

/** A root the layout ranked: its pages and the packed rank of its first page. */
type Ranked = { packedBase?: number; pages: readonly unknown[] }

/** The packed rank of each root's first page, by root rank, increasing, and the ranks packed in
 *  all: one word a root and one a bucket of ranks, nothing per packed rank. One per layout: the
 *  packed order is the instances, group by group. An engine holds ONE such object and rewrites it
 *  in place at each layout, growth or mount, so a reader built once reads the current index, never
 *  that of its creation. */
export type PlacementIndex = {
  baseOfRoot: Int32Array
  packedCount: number
  /** For each bucket of ranks, the root of its first rank (`bucketsOf`): where the search for a rank
   *  of the bucket starts. Written with the bases; built at the first lookup when a test left it out. */
  bucketRoot?: Int32Array
}

/** The root whose pages hold packed rank `packed`, or -1 past the packed ranks: the last root whose
 *  first rank is not past it — one of no page shares its base with the next and is never it. One
 *  read of the rank's bucket, then the few roots that begin inside it. */
export function rootOfPacked(index: PlacementIndex, packed: number) {
  const { baseOfRoot } = index
  if (!(packed >= 0 && packed < index.packedCount) || !baseOfRoot.length) return -1
  index.bucketRoot ??= bucketsOf(baseOfRoot, index.packedCount, PLACEMENT_BUCKET_SHIFT)
  return lastAtMostIn(baseOfRoot, index.bucketRoot, PLACEMENT_BUCKET_SHIFT, packed)
}

/** The cluster record (`../dag/info/clusterInfoLayout.ts`) of page `page` of placement `w`, as the
 *  kernels' `infoOf(i,w)` reads it: the page plus the placement's shift, a wrapping u32. Every
 *  placement of a page array reaches the array's records. */
export const infoAt = (infoShift: ArrayLike<number>, w: number, page: number) =>
  (page + infoShift[w]) >>> 0

/** The shift of a placement that has no cluster record now — an HLOD actor in no slot
 *  (`../dag/pack/packSlots.ts`) —: past every record, whatever the page, as no packing holds more
 *  pages (`SPARSE_IDS`). A kernel that reads a record of a page it did not cut tests this bit. */
export const UNSEATED = 0x80000000

/** The cluster record packed page `page` names (`infoAt`), -1 for a page no placement holds, or
 *  whose placement has none now (`UNSEATED`). */
export function infoOfPacked(index: PlacementIndex, infoShift: ArrayLike<number>, page: number) {
  const w = rootOfPacked(index, page)
  return w < 0 || infoShift[w] === UNSEATED ? -1 : infoAt(infoShift, w, page)
}

/** Root `root` was based at `index.baseOfRoot[root]`, `from` ranks in, and `index.packedCount` now
 *  reaches past them: the buckets those ranks open begin in it. A packing that places its roots one
 *  by one keeps the buckets this way, with no rebuild. */
export function openBuckets(index: PlacementIndex, root: number, from: number) {
  const first = ceilDiv(from, 2 ** PLACEMENT_BUCKET_SHIFT),
    end = ceilDiv(index.packedCount, 2 ** PLACEMENT_BUCKET_SHIFT)
  let buckets = index.bucketRoot ?? new Int32Array(0)
  if (buckets.length < end) {
    const grown = new Int32Array(Math.max(end, 2 * buckets.length))
    grown.set(buckets)
    buckets = index.bucketRoot = grown
  }
  buckets.fill(root, first, end)
}

/** Roots joined `roots` behind rank `from`: their packed bases posted behind the others' in `index` (`postPackedBases`), whose
 *  bases keep room for the next to join. */
export function appendPackedBases(roots: readonly Ranked[], from: number, index: PlacementIndex) {
  const room = resized(new Int32Array(index.baseOfRoot.buffer as ArrayBuffer), roots.length)
  index.baseOfRoot = room.subarray(0, roots.length)
  for (let rank = from; rank < roots.length; rank++) {
    const base = (roots[rank].packedBase = room[rank] = index.packedCount)
    index.packedCount += roots[rank].pages.length
    if (index.bucketRoot) openBuckets(index, rank, base)
  }
}

/**
 * Where the pages of a list are placed, in the order of that list: the roots, the packed rank of
 * each page and the index that names each packed rank's root. A reader that walks records from a
 * cut reads the placement of its `i`-th page with `locationOf`.
 */
export type PageLocations = {
  readonly roots: Placements
  readonly packed: ArrayLike<number>
  readonly placement: PlacementIndex
}

/** The root that places the `i`-th page of a located list. */
export function locationOf(locations: PageLocations, i: number) {
  return rootOf(locations.roots, rootOfPacked(locations.placement, locations.packed[i]))
}

/**
 * Posts each root's packed base, and writes the index that resolves a packed rank back to its root
 * into `into` — the engine's one index, a new one if none —, which it returns. What an engine does
 * once its roots were laid out, grown, mounted or removed, before any reader looks one up.
 */
export function postPackedBases(roots: readonly Ranked[], into?: PlacementIndex): PlacementIndex {
  let packed = 0
  for (let rank = 0; rank < roots.length; rank++) {
    roots[rank].packedBase = packed
    packed += roots[rank].pages.length
  }
  const baseOfRoot = new Int32Array(roots.length)
  for (let rank = 0; rank < roots.length; rank++) baseOfRoot[rank] = roots[rank].packedBase ?? 0
  const bucketRoot = bucketsOf(baseOfRoot, packed, PLACEMENT_BUCKET_SHIFT)
  return Object.assign(into ?? {}, { baseOfRoot, packedCount: packed, bucketRoot })
}
