import { createCutReadiness, type CutReadiness } from '../../geometry/cut/readiness.ts'
import { rootOfPacked } from '../../geometry/selection/placements.ts'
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
}

/** What the table of records holds between calls. */
interface RecordTable {
  /** The primitives by their first record: one a share, each wearing its own surface. */
  readonly prims: Map<number, Primitive>
  /** The shares of each page residency, by its first residency record (`recordShift`): the
   *  placements of one geometry wearing other surfaces, whose records a move of the pool rewrites
   *  together. */
  readonly byResidency: Map<number, Primitive[]>
  readonly block: ReturnType<typeof emptyGeometryBlock>
  readonly dirty: ReturnType<typeof createChangedRuns>
  words: Uint32Array<ArrayBuffer>
  /** The most depth units a record's coplanar layer carries since the table was built. */
  deepestUnits: number
  tables: CutTables | undefined
  /** What the table was built over beside the links: its records and the packing's pages. */
  infoCount: number
  packedCount: number
  /** The surfaces written since the last sync (`surfaceJournals`), opened at the first. */
  written?: Set<PageSurface>
  /** The records each sprite's or line's surface was worn by at the build: a primitive's base and
   *  the page's rank in it, two numbers a record (`rewriteWorn`). */
  readonly worn: Map<PageSurface, number[]>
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
    for (let k = 0; k < at.length; k += 2) writeRecord(rt, t, t.prims.get(at[k]!)!, at[k + 1]!)
  }
  written.clear()
}

/** Indexes record `p` of `prim` under the surface its page wears, a sprite's or a line's. */
function indexWorn(rt: WebgpuPagesCore, t: RecordTable, prim: Primitive, p: number) {
  const material = rt.layout.recordOf(prim.first + p)?.material
  if (!material || !(material.sprite || (material.lineWidth ?? 0) > 0)) return
  let at = t.worn.get(material)
  if (!at) t.worn.set(material, (at = []))
  at.push(prim.base, p)
}

/** Every record, from the pool as it stands: at the first read, and once the packing moved. */
function buildTable(rt: WebgpuPagesCore, t: RecordTable, next: CutTables) {
  t.tables = next
  t.prims.clear()
  t.byResidency.clear()
  t.worn.clear()
  t.dirty.clear()
  t.words = new Uint32Array(Math.max(1, next.infoCount) * RECORD_WORDS)
  t.deepestUnits = 0
  // A placement's records are its share's first placement's (`PackedDag.shares`): one a cluster
  // record, as the rasters read its surface (`infoShift`), never one a page residency, which the
  // placements of one geometry wearing other surfaces share.
  for (const w of next.shares) {
    const links = next.cutLinks[w],
      base = (links.pageBase + next.infoShift[w]) >>> 0,
      residency = (links.pageBase + next.recordShift[w]) >>> 0
    if (t.prims.has(base) || !links.pageCount) continue
    const readiness = createCutReadiness(links.structure)
    const prim = {
      base,
      first: links.pageBase,
      count: links.pageCount,
      readiness,
      sources: links.structure?.sources,
    }
    t.prims.set(base, prim)
    const shares = t.byResidency.get(residency)
    if (shares) shares.push(prim)
    else t.byResidency.set(residency, [prim])
    for (let p = 0; p < prim.count; p++) readPage(rt, prim, p)
    readiness.settle()
    for (let p = 0; p < prim.count; p++) {
      writeRecord(rt, t, prim, p)
      indexWorn(rt, t, prim, p)
    }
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

/** Packed page `page` moved in the pool (`RayRecords.moved`): the records of every share of its
 *  residency, one a surface its placements wear, read its slot again. */
function followMoved(rt: WebgpuPagesCore, t: RecordTable, page: number) {
  const { tables } = t
  if (!tables) return
  const w = rootOfPacked(rt.layout.placement, page),
    links = tables.cutLinks[w]
  if (!links) return
  const shares = t.byResidency.get((links.pageBase + tables.recordShift[w]) >>> 0)
  if (!shares) return
  for (const prim of shares) followPage(rt, t, prim, page - links.pageBase)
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
    byResidency: new Map(),
    worn: new Map(),
    block: emptyGeometryBlock(),
    dirty: createChangedRuns(),
    words: new Uint32Array(0),
    deepestUnits: 0,
    tables: undefined,
    infoCount: -1,
    packedCount: -1,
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
    /** Packed page `page` — its primitive page's least rank — took a slot, moved or left the pool,
     *  as the residency log names it once per primitive (`../../geometry/residency/residencyFollow.ts`),
     *  or was given up for good or taken back (`../../geometry/cluster/clusterResidency.ts`,
     *  `onRefused`): its records, one a surface its placements wear, read the slot again on the
     *  cache. */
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
