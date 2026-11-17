// A small shadow world for the prefiltered distant shadow's kernels, run by `shaderRun`: one row of
// 128 pool pages, a page table of four map blocks, each map's record, and the filtered pools (bytes in
// words, the history), with the accessors a test reads and writes them by. A kernel that shares
// workgroup memory (the separable passes, the merge down) is run a function at a time: its threads'
// loads first, its stores after, as the barrier between them orders them.
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { PAGED_SHADOW_PROJECTION_RECORD_WORD as RECORD } from '../../../lighting/shadows/pagedShadow/projection/projectionData.ts'
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import {
  PAGED_SHADOW_LEVEL0_PAGES,
  PAGED_SHADOW_LEVEL0_TEXELS,
  PAGED_SHADOW_PAGE_TEXELS,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import { pagedShadowFilterableKernels } from './filterableWgsl.ts'
import {
  pagedShadowLayout,
  type PagedShadowResourceOptions,
} from '../../../lighting/shadows/pagedShadow/layout.ts'
import {
  PAGED_SHADOW_ENTRY_SECONDARY_BIT,
  PAGED_SHADOW_FILTERABLE_PAGE_BYTES,
  PAGED_SHADOW_FILTERABLE_PAGE_SIZE,
  PAGED_SHADOW_FILTER_LIST_FILTERABLE,
  PAGED_SHADOW_FILTER_LIST_SEPARABLE,
  PAGED_SHADOW_HISTORY_BLEND_WORD,
  pagedShadowHistoryHeader,
  pagedShadowHistoryLayout,
} from '../../../lighting/shadows/pagedShadow/prefilteredConstants.ts'

const POOL_PAGES = 128
const X_PARTS = ['pagedShadowFilterableXLoad', 'pagedShadowFilterableXStore']
const Y_PARTS = ['pagedShadowFilterableYLoad', 'pagedShadowFilterableYStore']
const OPTIONS: PagedShadowResourceOptions = {
  coverMode: 'suns',
  fullMapCapacity: 7,
  sunMapCapacity: 3,
  poolPages: POOL_PAGES,
}
const PAGE_WORDS = PAGED_SHADOW_FILTERABLE_PAGE_BYTES / 4
/** The table: four map blocks a row, 128 pages wide; the cover twice as fine. */
const TABLE = [512, 384] as const
const COVER = [1024, 768] as const
/** The history's regions: four ids, the records of four maps, the table and the cover. */
const RECORD_WORDS = 100
/** The words of the header the regions lie behind. */
const HEADER_WORDS = pagedShadowHistoryHeader(
  pagedShadowHistoryLayout(pagedShadowLayout(OPTIONS)),
  0,
).length
const HISTORY = {
  ids: HEADER_WORDS,
  records: HEADER_WORDS + 4,
  table: HEADER_WORDS + 4 + 4 * RECORD_WORDS,
  cover: HEADER_WORDS + 4 + 4 * RECORD_WORDS + TABLE[0] * TABLE[1],
  words: HEADER_WORDS + 4 + 4 * RECORD_WORDS + TABLE[0] * TABLE[1] + COVER[0] * COVER[1],
}

/** An orthographic map's transform: a unit of the map's frame is a texel, its centre at the UV (½, ½),
 *  the depth as it is. */
export const orthoMap = () => {
  const texel = 1 / PAGED_SHADOW_LEVEL0_TEXELS
  return new Mat([texel, 0, 0, 0, 0, texel, 0, 0, 0, 0, 1, 0, 0.5, 0.5, 0, 1])
}

export interface MapOptions {
  flags?: number
  /** The clip depths of the map's range: inner, outer. */
  range?: [number, number]
  mapLevel?: number
  levelsLeft?: number
  cornerSteps?: [number, number]
  /** The map's transform to UV; an orthographic one over the whole map by default. */
  to?: Mat
}

export interface PreviousMapOptions extends MapOptions {
  /** The previous frame's transform to UV, its origin shift and the clipmap's origin in its frame. */
  to?: Mat
  shift?: number[]
  origin?: number[]
}

/** The world, its programs and its accessors. */
export function filterableWorld() {
  const kernels = pagedShadowFilterableKernels(
    pagedShadowLayout({ ...OPTIONS, prefilteredDistant: true }),
  )
  const consts = wgslConstants(kernels.filterableX.code)
  const bytes = () => new Uint32Array(POOL_PAGES * PAGE_WORDS)
  const world = {
    pagedShadow: {
      ...{ poolPages: POOL_PAGES, poolRowShift: 7, poolRowMask: 127 },
      ...{ pageTableSize: [...TABLE], coverSize: [...COVER] },
      coverMipOffset: [
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ],
    },
    pagedShadowPageTable: new Uint32Array(TABLE[0] * TABLE[1]),
    pagedShadowProjectionData: [] as Record<string, unknown>[],
    pagedShadowPoolPageInfo: Array.from({ length: POOL_PAGES }, () => ({
      ...{ flags: 0, lastWantedStamp: 0, mapId: 0, mipLevel: 0 },
      pageAddress: [0, 0],
    })),
    pagedShadowPool0: new Uint32Array(
      POOL_PAGES * PAGED_SHADOW_PAGE_TEXELS * PAGED_SHADOW_PAGE_TEXELS,
    ),
    pagedShadowFilterablePages: new Uint32Array(2 * POOL_PAGES),
    pagedShadowFilterableTemp: bytes(),
    pagedShadowFilterableSeparate: bytes(),
    pagedShadowPrevFilterableSeparate: bytes(),
    pagedShadowFilterableMerged: bytes(),
    pagedShadowFilterableHistory: new Uint32Array(HISTORY.words),
    bitcast_i32: (x: number) => x | 0,
    // The workgroup memory of the kernels.
    pagedShadowFilterRow: Array<number>(PAGED_SHADOW_PAGE_TEXELS + 4).fill(0),
    pagedShadowBlendGroup: {} as Record<string, unknown>,
    pagedShadowMergePage: Array<number>(32).fill(0),
    pagedShadowMergeBias: Array.from({ length: 32 }, () => [0, 0]),
  }
  const poolOf = (k: number) => [k & 127, k >> 7]
  /** Map `id`: its record, its block of the table at (128 · id, 0). */
  const addMap = (id: number, o: MapOptions = {}) => {
    world.pagedShadowProjectionData[id] = {
      ...{ tableOrigin: PAGED_SHADOW_LEVEL0_PAGES * id, finestMip: 0, flags: o.flags ?? 0 },
      ...{ dynamicDepthCullRange: o.range ?? [0.5, 1], mapLevel: o.mapLevel ?? 0 },
      ...{ levelsLeft: o.levelsLeft ?? 1, cornerSteps: o.cornerSteps ?? [0, 0] },
      ...{
        shiftedToMapUv: o.to ?? orthoMap(),
        originShiftHigh: [0, 0, 0],
        originShiftLow: [0, 0, 0],
      },
      ...{ clipmapOrigin: [0, 0, 0], levelBias: 0 },
      // Reverse depth: the view depth is the clip depth, negated.
      lightViewToClip: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]),
    }
  }
  /** Pool page `pool` holds the virtual page `page` of map `map` at its own level; the table says so,
   *  with the secondary bit where asked; `written` leaves its dynamic layer as drawn into. */
  const addPage = (
    pool: number,
    map: number,
    page: [number, number],
    o: { secondary?: boolean; written?: boolean } = {},
  ) => {
    const [x, y] = poolOf(pool)
    const entry = consts.PAGED_SHADOW_ENTRY_MAPPED_BIT + consts.PAGED_SHADOW_ENTRY_DRAWABLE_BIT
    world.pagedShadowPageTable[tableAt(map, page)] =
      (x | (y << 10) | entry | (o.secondary ? PAGED_SHADOW_ENTRY_SECONDARY_BIT : 0)) >>> 0
    const info = world.pagedShadowPoolPageInfo[pool]
    info.mapId = map
    info.pageAddress = [...page]
    info.flags = 1 | (o.written ? 0 : consts.PAGED_SHADOW_META_DYNAMIC_CLEARED)
  }
  const tableAt = (map: number, page: [number, number]) =>
    page[1] * TABLE[0] + PAGED_SHADOW_LEVEL0_PAGES * map + page[0]
  /** A byte of a pool: texel (x, y) of a page, border included; in the temporary pool, which has no border,
   *  its inner texel (x, y) with a stride of the page's texels. */
  const byteAt = (buffer: Uint32Array, page: number, x: number, y: number) =>
    page * PAGED_SHADOW_FILTERABLE_PAGE_BYTES +
    (buffer === world.pagedShadowFilterableTemp
      ? y * PAGED_SHADOW_PAGE_TEXELS + x
      : y * PAGED_SHADOW_FILTERABLE_PAGE_SIZE + x)
  const getByte = (buffer: Uint32Array, page: number, x: number, y: number) => {
    const b = byteAt(buffer, page, x, y)
    return (buffer[b >> 2] >>> ((b & 3) * 8)) & 255
  }
  const setByte = (buffer: Uint32Array, page: number, x: number, y: number, v: number) => {
    const b = byteAt(buffer, page, x, y)
    const shift = (b & 3) * 8
    buffer[b >> 2] = ((buffer[b >> 2] & ~(255 << shift)) | (v << shift)) >>> 0
  }
  /** The pages the passes work on: list `list` of the page lists. */
  const list = (which: 'separable' | 'filterable', pages: number[]) => {
    const at =
      which === 'separable'
        ? PAGED_SHADOW_FILTER_LIST_SEPARABLE
        : PAGED_SHADOW_FILTER_LIST_FILTERABLE
    pages.forEach((page, i) => (world.pagedShadowFilterablePages[at * POOL_PAGES + i] = page))
  }
  /** A pool depth at (x, y) of the page at pool address `pool`, as the raster writes it. */
  const setDepth = (pool: number, x: number, y: number, depth: number) => {
    world.pagedShadowPool0[
      pool * PAGED_SHADOW_PAGE_TEXELS * PAGED_SHADOW_PAGE_TEXELS + y * PAGED_SHADOW_PAGE_TEXELS + x
    ] = f32Bits(depth)
  }
  const h = world.pagedShadowFilterableHistory
  h.set([HISTORY.records, HISTORY.table, HISTORY.cover, HISTORY.ids])
  /** The previous frame's map `id` in the history: its record, its block of the table at (128 · id, 0). */
  const addPreviousMap = (id: number, o: PreviousMapOptions = {}) => {
    const at = HISTORY.records + id * RECORD_WORDS
    h[at + RECORD.tableOrigin] = PAGED_SHADOW_LEVEL0_PAGES * id
    h[at + RECORD.mapLevel] = o.mapLevel ?? 0
    h[at + RECORD.levelsLeft] = o.levelsLeft ?? 1
    h[at + RECORD.flags] = o.flags ?? 0
    ;(o.to ?? orthoMap()).m.forEach((v, i) => (h[at + RECORD.shiftedToMapUv + i] = f32Bits(v)))
    ;(o.shift ?? [0, 0, 0]).forEach((v, i) => (h[at + RECORD.originShiftHigh + i] = f32Bits(v)))
    ;(o.origin ?? [0, 0, 0]).forEach((v, i) => (h[at + RECORD.clipmapOrigin + i] = f32Bits(v)))
  }
  /** The previous page table's entry of map `map`'s virtual page `page`: pool page `pool`. */
  const addPreviousPage = (map: number, page: [number, number], pool: number, secondary = true) => {
    const [x, y] = poolOf(pool)
    const entry = consts.PAGED_SHADOW_ENTRY_MAPPED_BIT + consts.PAGED_SHADOW_ENTRY_DRAWABLE_BIT
    h[HISTORY.table + tableAt(map, page)] =
      (x | (y << 10) | entry | (secondary ? PAGED_SHADOW_ENTRY_SECONDARY_BIT : 0)) >>> 0
  }
  /** The previous receiver cover of the half page `quadrant` of a page: its 4 x 4 bits `mask`. */
  const addPreviousCover = (
    map: number,
    page: [number, number],
    quadrant: [number, number],
    mask: number,
  ) => {
    const x = 2 * (PAGED_SHADOW_LEVEL0_PAGES * map + page[0]) + quadrant[0]
    h[HISTORY.cover + (2 * page[1] + quadrant[1]) * COVER[0] + x] = mask
  }
  const history = {
    /** The blend the filter keeps of the previous frame; map ids `current` came from `previous`. */
    blend: (blend: number) => (h[PAGED_SHADOW_HISTORY_BLEND_WORD] = f32Bits(blend)),
    previousId: (current: number, previous: number) => (h[HISTORY.ids + current] = previous + 1),
  }
  /** The pool the border pass of kernel `name` works on. */
  const target = (name: string) =>
    name === 'filterableBorderMerged'
      ? world.pagedShadowFilterableMerged
      : world.pagedShadowFilterableSeparate
  type Functions = Record<string, (...a: unknown[]) => unknown>
  const functions = (name: keyof typeof kernels, names: string[]) =>
    shaderRun<Functions>(kernels[name].code, names, {
      ...consts,
      ...world,
      pagedShadowFilterableTarget: target(name),
    })
  /** Kernel `name`, one without workgroup memory, run for the thread `args`' first. */
  const run = <A extends unknown[]>(name: keyof typeof kernels, ...args: A) => {
    const entry = kernels[name].entryPoint
    functions(name, [entry])[entry](...args)
  }
  /** A separable pass for the group `wid` of a dispatch of `count` groups: every thread of the group
   *  loads its texels, then the threads `texels` store theirs. */
  const runLine = (
    name: 'filterableX' | 'filterableY',
    wid: number[],
    count: number[],
    texels: number[],
  ) => {
    const [load, store] = name === 'filterableX' ? X_PARTS : Y_PARTS
    const f = functions(name, ['pagedShadowFilterGroupOf', load, store])
    const group = f.pagedShadowFilterGroupOf(wid, count)
    for (let texel = 0; texel < PAGED_SHADOW_PAGE_TEXELS; texel++) f[load](group, texel)
    for (const texel of texels) f[store](group, texel)
  }
  /** The merge down of the tile `wid` of a dispatch of `count`: every thread finds a level's page, then
   *  the threads store their 2 x 2 texels. */
  const runTile = (wid: number[], count: number[]) => {
    const f = functions('filterableMergeDown', [
      'pagedShadowMergeGroupOf',
      'pagedShadowFilterableMergeSource',
      'pagedShadowFilterableMergeStore',
    ])
    const group = f.pagedShadowMergeGroupOf(wid, count)
    for (let lane = 0; lane < 256; lane++) f.pagedShadowFilterableMergeSource(group, lane)
    for (let lane = 0; lane < 256; lane++)
      f.pagedShadowFilterableMergeStore(group, [lane % 16, Math.floor(lane / 16)])
  }
  return {
    ...{ kernels, consts, world, addMap, addPage, getByte, setByte, setDepth, list },
    ...{ history, addPreviousMap, addPreviousPage, addPreviousCover, run, runLine, runTile },
  }
}
