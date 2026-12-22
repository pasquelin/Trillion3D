import { createCutReadiness, type CutReadiness } from '../../geometry/cut/readiness.ts'
import { rootOfPacked } from '../../geometry/selection/placements.ts'
import { slotInfoBase } from '../../geometry/dag/pack/packSlots.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import type { CutTables } from '../../geometry/dag/cut/cutReaders.ts'
import { FLAG_CLUSTER_PAGE } from '../../visibility/types.ts'
import { rowIndexCount } from '../../geometry/rows/page/pageRow.ts'
import { emptyGeometryBlock, rowGeometry } from '../../geometry/rows/page/pageRowMaterial.ts'
import type { VisMaterial } from '../../visibility/materialType.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceJournals } from '../../geometry/pages/surfaceWrites.ts'
import type { WebgpuPagesCore } from '../../frame/backend/runtime.ts'
import { createChangedRuns } from '../../geometry/residency/ranges.ts'
import { f32Bits } from '../../../../math/src/float/bits.ts'
import { neverCulled } from '../../visibility/shader/spriteWgsl.ts'
import { depthLayerUnits, MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'

/** Words of a record of the table: its pool slot plus one (zero out of the pool), its flags and its
 *  coplanar layer's depth units (`RECORD_DEPTH_SHIFT`), the first vertex of its float geometry, its
 *  corners, and a sprite's rotation in radians, the bits of an f32 (`RECORD_ROTATION`, 0 on any
 *  other surface). */
export const RECORD_WORDS = 5
/** The word of a record holding a sprite's rotation (`writeSpriteWords`'s first). */
export const RECORD_ROTATION = 4
/** A record's flags beside `FLAG_CLUSTER_PAGE`: a ray tests it — the finest the pool holds of its
 *  surface —; it is a sprite, its quad met turned to the camera as every raster turns it
 *  (`SPRITE_WGSL`), and one that keeps its size on screen (`RECORD_SPRITE_FIXED`, the rasters'
 *  mode −1); its quads are line segments, met where the ray passes within its reach of one
 *  (`rayPageWgsl.ts`). */
export const RECORD_DRAWABLE = 1,
  RECORD_SPRITE = 2,
  RECORD_LINE = 4,
  RECORD_SPRITE_FIXED = 8
/** Where the flags hold the depth units the rasters lift the cluster by for its own coplanar layer
 *  (`depthLayerUnits`, the decode's `depthBias` of it): the top bits, as many as the deepest layer's
 *  units take. A ray's hit is lifted by them and its placement's layer (`rqLift`). */
export const RECORD_DEPTH_SHIFT = Math.clz32(depthLayerUnits(MAX_DEPTH_LAYER))

/** One primitive's records: their first, its pages' records, the readiness the pool decides, and
 *  which of its clusters a finer group produced (`ClusterStructureIndex.sources`). */
type Primitive = {
  base: number
  first: number
  count: number
  readiness: CutReadiness
  sources: Int32Array | undefined
  /** The taking of its slots it was read at (`DagSlots.takes`), 0 outside them. */
  take: number
  /** The surfaces its records are indexed under (`RecordTable.worn`). */
  worn: Set<PageSurface>
}

/** What the table of records holds between calls. */
interface RecordTable {
  /** The primitives by their first record: one a share, each wearing its own surface. */
  readonly prims: Map<number, Primitive>
  readonly block: ReturnType<typeof emptyGeometryBlock>
  readonly dirty: ReturnType<typeof createChangedRuns>
  words: Uint32Array<ArrayBuffer>
  /** The most depth units a record's coplanar layer carries since the table was built. */
  deepestUnits: number
  tables: CutTables | undefined
  /** What the table was built over beside the links: its records and the packing's pages. */
  infoCount: number
  packedCount: number
  /** The moves of the slots' actors read so far (`DagSlots.revision`). */
  slotRevision: number
  /** The surfaces written since the last sync (`surfaceJournals`), opened at the first. */
  written?: Set<PageSurface>
  /** The records each sprite's or line's surface was worn by at the build: per primitive, by its
   *  base, the pages' ranks in it (`rewriteWorn`). */
  readonly worn: Map<PageSurface, Map<number, number[]>>
}

/** The flags of a record whose surface draws a sprite, kept on screen or not (`neverCulled`): none
 *  on a surface that draws no sprite. */
const spriteFlags = (surface: Pick<VisMaterial, 'sprite'>) =>
  !surface.sprite ? 0 : RECORD_SPRITE | (neverCulled(surface) ? RECORD_SPRITE_FIXED : 0)

/** Record `first + p`'s words from page `page`, its `p`th, of a primitive. */
function writeRecord(rt: WebgpuPagesCore, t: RecordTable, prim: Primitive, p: number) {
  const { words } = t
  const page = prim.first + p,
    rec = rt.layout.recordOf(page),
    r = (prim.base + p) >>> 0,
    at = r * RECORD_WORDS
  if (!rec || at + RECORD_WORDS > words.length) return
  const geo = rowGeometry(rec, rt.vis.geometryBlocks, t.block),
    slot = rt.layout.clusters.offsetOf(page),
    // The cut rule at a zero threshold: a cluster of the finest level stands for itself, a coarser
    // one only while the finer group replacing it is not ready.
    finest = !prim.sources || prim.sources[p] < 0,
    ready = prim.readiness.isReady(p) && (finest || !prim.readiness.isChildReady(p))
  words[at] = geo && slot >= 0 ? slot + 1 : 0
  const units = depthLayerUnits(rec.depthLayer)
  t.deepestUnits = Math.max(t.deepestUnits, units)
  // A voxel page draws its bricks' boxes, no triangle of the surface: a ray takes the finer
  // clusters it stands for, never it — a far-field drawing, not a surface to hit.
  words[at + 1] =
    (geo?.quantized ? FLAG_CLUSTER_PAGE : 0) |
    (geo && slot >= 0 && ready && !geo.voxel ? RECORD_DRAWABLE : 0) |
    spriteFlags(rec.material) |
    ((rec.material.lineWidth ?? 0) > 0 ? RECORD_LINE : 0) |
    (units << RECORD_DEPTH_SHIFT)
  words[at + 2] = geo?.vertexBase ?? 0
  words[at + 3] = rowIndexCount(rec)
  words[at + RECORD_ROTATION] = f32Bits(rec.material.sprite?.rotation ?? 0)
  t.dirty.mark(r)
}

/** Page `p` of `prim` read into its readiness: in or out of the pool as the cache holds it, and
 *  given up for good or not as the clusters flag it (`refusedFlag`) — a root whose bytes never come
 *  holds its sibling roots back no longer. */
function readPage(rt: WebgpuPagesCore, prim: Primitive, p: number) {
  const { clusters } = rt.layout,
    page = prim.first + p
  prim.readiness.refuse(p, clusters.refusedFlag(page) !== 0)
  prim.readiness.set(p, clusters.offsetOf(page) >= 0)
}

/** Page `p` of `prim` read again, and the records whose readiness that moved. */
function followPage(rt: WebgpuPagesCore, t: RecordTable, prim: Primitive, p: number) {
  readPage(rt, prim, p)
  prim.readiness.settle((q) => writeRecord(rt, t, prim, q))
  writeRecord(rt, t, prim, p)
}

/** The records of the pages wearing a surface `written` names written again — a sprite's rotation,
 *  a line's width, repainted in place (`redeclareSurface`), which no move of the pool names —, as
 *  the build indexed them (`worn`): only a sprite's or a line's surface writes a word of a record,
 *  and one that was is rewritten whatever it draws now. */
function rewriteWorn(t: RecordTable, written: Set<PageSurface>, rt: WebgpuPagesCore) {
  for (const surface of written) {
    const at = t.worn.get(surface)
    if (!at) continue
    for (const [base, ranks] of at) for (const p of ranks) writeRecord(rt, t, t.prims.get(base)!, p)
  }
  written.clear()
}

/** Indexes record `p` of `prim` under the surface its page wears, a sprite's or a line's. */
function indexWorn(rt: WebgpuPagesCore, t: RecordTable, prim: Primitive, p: number) {
  const material = rt.layout.recordOf(prim.first + p)?.material
  if (!material || !(material.sprite || (material.lineWidth ?? 0) > 0)) return
  const at = entryOf(t.worn, material, () => new Map<number, number[]>())
  entryOf(at, prim.base, () => []).push(p)
  prim.worn.add(material)
}

/** Every record, from the pool as it stands: at the first read, and once the packing moved. */
function buildTable(rt: WebgpuPagesCore, t: RecordTable, next: CutTables) {
  t.tables = next
  t.prims.clear()
  t.worn.clear()
  t.dirty.clear()
  t.words = new Uint32Array(Math.max(1, next.infoCount) * RECORD_WORDS)
  t.deepestUnits = 0
  // A placement's records are its share's first placement's (`PackedDag.shares`): one a cluster
  // record, as the rasters read its surface (`infoShift`), never one a page residency, which the
  // placements of one geometry wearing other surfaces share.
  next.shares.forEach((w, share) => {
    if (w >= 0) addShare(rt, t, next, w, share)
  })
  t.slotRevision = next.slots?.revision ?? 0
}

/** The records of share `share`, whose first placement is `w`, from the pool as it stands. */
function addShare(rt: WebgpuPagesCore, t: RecordTable, next: CutTables, w: number, share: number) {
  const links = next.cutLinks[w],
    base = (links.pageBase + next.infoShift[w]) >>> 0
  if (t.prims.has(base) || !links.pageCount) return
  const readiness = createCutReadiness(links.structure)
  const prim = {
    base,
    first: links.pageBase,
    count: links.pageCount,
    readiness,
    sources: links.structure?.sources,
    take: next.slots?.takes[share - next.slots.firstShare] ?? 0,
    worn: new Set<PageSurface>(),
  }
  t.prims.set(base, prim)
  for (let p = 0; p < prim.count; p++) readPage(rt, prim, p)
  readiness.settle()
  for (let p = 0; p < prim.count; p++) {
    writeRecord(rt, t, prim, p)
    indexWorn(rt, t, prim, p)
  }
}

/** The records of `prim`, which left its slot, let go: a ray meets none of them. */
function dropPrimitive(t: RecordTable, prim: Primitive) {
  t.prims.delete(prim.base)
  t.words.fill(0, prim.base * RECORD_WORDS, (prim.base + prim.count) * RECORD_WORDS)
  for (let p = 0; p < prim.count; p++) t.dirty.mark(prim.base + p)
  for (const surface of prim.worn) {
    const at = t.worn.get(surface)!
    at.delete(prim.base)
    if (!at.size) t.worn.delete(surface)
  }
}

/** The slots taken or left since the last sync (`CutTables.slots`) hold the records of the actor in
 *  each now — the same actor's come back read again, its pages may have moved meanwhile. Every one
 *  that left goes first: another's records may lie across its slots. O(slots), and the clusters of
 *  the actors that came and went. */
function followSlots(rt: WebgpuPagesCore, t: RecordTable, next: CutTables) {
  const { slots } = next
  if (!slots || slots.revision === t.slotRevision) return
  t.slotRevision = slots.revision
  const { firstShare, count, takes } = slots
  for (let at = 0; at < count; at++) {
    const held = t.prims.get(slotInfoBase(slots, at))
    if (held && (next.shares[firstShare + at]! < 0 || held.take !== takes[at]))
      dropPrimitive(t, held)
  }
  for (let at = 0; at < count; at++) {
    const w = next.shares[firstShare + at]!
    if (w >= 0) addShare(rt, t, next, w, firstShare + at)
  }
}

/** The table over `next` (`RayRecords.sync`), built again when the packing or its pages were laid
 *  anew, else the records of the surfaces written since rewritten. True when it was built. */
function syncTable(rt: WebgpuPagesCore, t: RecordTable, next: CutTables) {
  const { packedPages } = rt.layout
  const written = (t.written ??= surfaceJournals.open())
  if (
    next.cutLinks === t.tables?.cutLinks &&
    next.infoCount === t.infoCount &&
    packedPages.length === t.packedCount
  ) {
    followSlots(rt, t, next)
    if (written.size) rewriteWorn(t, written, rt)
    return false
  }
  t.infoCount = next.infoCount
  t.packedCount = packedPages.length
  buildTable(rt, t, next)
  // Every record read its surface as it stands.
  written.clear()
  return true
}

/** Packed page `page` moved in the pool (`RayRecords.moved`): the record of the share it names —
 *  its placement's cluster records (`infoShift`), one a surface its placements wear — reads its
 *  slot again. Every share is named on its own: the residency log names a moved page once a share
 *  (`eachPrimitive`), a refusal every packed rank of the page (`clusterResidency.ts`,
 *  `followRefusal`), so no call rewrites the shares beside it. */
function followMoved(rt: WebgpuPagesCore, t: RecordTable, page: number) {
  const { tables } = t
  if (!tables) return
  const w = rootOfPacked(rt.layout.placement, page),
    links = tables.cutLinks[w]
  if (!links) return
  const prim = t.prims.get((links.pageBase + tables.infoShift[w]) >>> 0)
  if (prim) followPage(rt, t, prim, page - links.pageBase)
}

/**
 * WHAT A RAY DECODES OF EACH CLUSTER, WHEREVER IT IS DRAWN OR NOT: one record a cluster record of
 * the packing (`PackedDag.infoShift`, shared by every placement of its primitive wearing its surface,
 * as the rasters read it: a sprite's rule, a line's width are its surface's) —
 * where its geometry lies in the pool, how to decode it (`rowGeometry`, `rowIndexCount`, the
 * rasters' own words for a row), and whether a ray tests it. A ray tests the finest representation
 * the POOL holds: the cut rule at no threshold (`../../geometry/cut/rule.ts`) over the readiness of the
 * engine's one derivation (`createCutReadiness`), fed by the pool's residency — never by the
 * clusters this frame's views draw, so a page out of every view is met as one in it. A record's slot is
 * read where it is true, on the cache (`../../geometry/cluster/pageState.ts`, `offsetOf`), never kept on the host:
 * the residency log names the pages whose slot moved (`moved`), each record written again from the
 * cache, and the words go up in runs (`rayQuery.ts`).
 */
export function createRayRecords(rt: WebgpuPagesCore) {
  const t: RecordTable = {
    prims: new Map(),
    worn: new Map(),
    block: emptyGeometryBlock(),
    dirty: createChangedRuns(),
    words: new Uint32Array(0),
    deepestUnits: 0,
    tables: undefined,
    infoCount: -1,
    packedCount: -1,
    slotRevision: 0,
  }
  return {
    /** The table over `next`, built again when the packing or its pages were laid anew. True when it
     *  was: every word goes up. */
    sync: (next: CutTables) => syncTable(rt, t, next),
    /** The journal of the surfaces' writes is closed. */
    dispose() {
      if (t.written) surfaceJournals.close(t.written)
      t.written = undefined
    },
    /** Packed page `page` took a slot, moved or left the pool, as the residency log names it once
     *  a share — its least rank (`../../geometry/residency/residencyFollow.ts`) —, or was given up
     *  for good or taken back, every rank of it named (`../../geometry/cluster/clusterResidency.ts`,
     *  `onRefused`): the record of the share it names, and of it alone, reads the slot again on the
     *  cache (`followMoved`). */
    moved: (page: number) => followMoved(rt, t, page),
    /** The words. */
    get words() {
      return t.words
    },
    /** The most depth units a record's coplanar layer carries (`RECORD_DEPTH_SHIFT`): what a hit's
     *  own cluster lifts it by at most. */
    get deepestUnits() {
      return t.deepestUnits
    },
    /** The records written since the last call, increasing: a view the next call overwrites. */
    takeDirty: () => t.dirty.take(),
  }
}
export type RayRecords = ReturnType<typeof createRayRecords>
