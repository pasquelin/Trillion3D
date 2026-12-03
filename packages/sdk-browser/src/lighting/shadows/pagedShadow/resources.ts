/**
 * Every GPU buffer of the paged shadow map system, sized by `layout.ts`, and the WGSL binding
 * declarations for them.
 *
 * The tables could be allocated per frame for the current map count, extracting the ones the next
 * frame reads. Here they are persistent, sized for a maximum count, and the extracted set is
 * double-buffered: `frames[current]` / `frames[prev]`, swapped by `swapFrames()` at the point the
 * frame data is extracted. The members no pass reads as the previous frame's are one buffer in
 * both frames (`SHARED_FRAME_MEMBERS`). A count above the maximum needs a new
 * `createPagedShadowResources` (which drops the cache).
 *
 * 2D tables are storage buffers of u32, row-major, mips concatenated (see `pageTableWgsl.ts`). The
 * page pool (R32 texel array, 2 slices) is, a slice, one buffer bound whole
 * (`poolSliceBytes`), its texels page by page (`pagedShadowPoolTexelIndexWgsl`): the pages a device's
 * binding holds are the most it grants (`pagedShadowPoolPagesBound`). The paged shadow map passes bind both slices; a
 * reader outside them (`../../direct/shadowWgsl.ts`: translucent surfaces) the first
 * (`PAGED_SHADOW_FORWARD_LAYOUT`).
 */
import {
  PAGED_SHADOW_LOG2_PAGE,
  PAGED_SHADOW_PAGE_TEXELS,
  PAGED_SHADOW_POOL_SLICES,
} from './constants.ts'
import { PAGED_SHADOW_STRUCTS_WGSL } from './pageTableWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from './projection/projectionDataWgsl.ts'
import { PAGED_SHADOW_UNIFORMS_WGSL } from './uniforms.ts'
import { writeChangedCopy } from '../../../gpu/core/writeChanged.ts'
import {
  createWebgpuBindIdentity,
  type WebgpuBindIdentity,
} from '../../../gpu/bind/bindIdentity.ts'
import { pendingMade } from '../../../gpu/core/tableGrowth.ts'
import { grantsStageStorage } from '../../../gpu/core/stageStorage.ts'
import type {
  PagedShadowCastState,
  PagedShadowOcclusionContext,
  PagedShadowPageManagementContext,
  PagedShadowProjectionState,
  PagedShadowRenderContext,
  PagedShadowThrottleState,
} from '../../../modules/shadows/engine.ts'
import {
  pagedShadowLayout,
  type PagedShadowLayout,
  type PagedShadowResourceOptions,
} from './layout.ts'
import {
  createKeptTables,
  createOcclusion,
  encodeKeptCarry,
  type PagedShadowKeptTables,
  type PagedShadowOcclusionResources,
} from './occlusion/occlusionResources.ts'
import { madeBytesOf } from '../../../gpu/core/textureBytes.ts'
import {
  bufferBytes,
  filterableBufferSizes,
  filterableHistoryBytes,
  frameBufferSizes,
  poolSliceBytes,
  setBufferSizes,
  SHARED_FRAME_MEMBERS,
  tableBufferSizes,
} from './layoutBytes.ts'
import {
  PAGED_SHADOW_FILTER_ARGS_INIT,
  pagedShadowHistoryHeader,
  pagedShadowHistoryLayout,
} from './prefilteredConstants.ts'
import { wgslBlock, type WgslDecl, wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'

/** One frame's buffers; `pageTable`, `receiverCover` and `staleRects` are the same
 *  buffer in both frames (`SHARED_FRAME_MEMBERS`). */
export interface PagedShadowFrameBuffers {
  uniforms: GPUBuffer
  pageTable: GPUBuffer
  pageMarks: GPUBuffer
  receiverCover: GPUBuffer
  pageRequests: GPUBuffer
  staleRects: GPUBuffer
  mappedRects: GPUBuffer
  projectionData: GPUBuffer
  /** The page lists (`freePagesWgsl.ts`): the frame builds its own and reads the requested list of
   *  the previous frame's (`prev`), the order its pages are taken in. A table growth carries it. */
  freePages: GPUBuffer
}

/**
 * The prefiltered distant shadow's buffers (`prefilteredConstants.ts` lays them), made with a set
 * whose layout asks it (`PagedShadowLayout.prefilteredDistant`): the byte pools a filtered page of
 * `PAGED_SHADOW_FILTERABLE_PAGE_BYTES` a pool page — `separate`, one the frame writes and the other its
 * history, by the frame's parity (`pagedShadowFrameParity`), `merged` the projection reads, which the
 * separable passes use as their temporary pool —, the indirect `args` and their empty form
 * `argsInit`, the `pages` lists, and the `history` of the previous frame.
 */
interface PagedShadowFilterable {
  separate: [GPUBuffer, GPUBuffer]
  merged: GPUBuffer
  args: GPUBuffer
  argsInit: GPUBuffer
  pages: GPUBuffer
  /** The map ids, the previous frame's projection records, page table and receiver cover of the
   *  suns' maps, laid by `pagedShadowHistoryLayout`; the plan writes the ids (`uploadFilterableHistory`), the
   *  frame end the rest (`keepFilterableHistory`). */
  history: GPUBuffer
  /** Whether the history holds the previous frame (`keepFilterableHistory`). */
  historyValid: boolean
  /** Whether the frame has a map that holds the prefiltered distant shadow, set by the plan: the
   *  frame resets, filters and keeps the history only then. */
  active: boolean
}

export interface PagedShadowResources {
  layout: PagedShadowLayout
  frames: [PagedShadowFrameBuffers, PagedShadowFrameBuffers]
  current: PagedShadowFrameBuffers
  prev: PagedShadowFrameBuffers
  /** Persistent, updated in place by the pool page address update (one buffer in both frames). */
  poolPageInfo: GPUBuffer
  /** The raster marks: a word per pool page in each of `PAGED_SHADOW_DIRTY_SLICES` slices, slice by slice. */
  rasterMarks: GPUBuffer
  /** The next-map data, indexed by the previous frame's id. */
  nextMaps: GPUBuffer
  /** Slice 0 dynamic, 1 static, and with the overdraw view (`layout.overdraw`) 2 the draws counted a texel. */
  pagePool: GPUBuffer[]
  /** The occlusion culling's pyramid and build buffers, where the layout asks them
   *  (`occlusion/occlusionResources.ts`). */
  occlusion?: PagedShadowOcclusionResources
  /** Each frame set's kept tables, `kept[k]` with `frames[k]`, where the layout asks the occlusion. */
  kept?: [PagedShadowKeptTables, PagedShadowKeptTables]
  /** The `PAGED_SHADOW_COUNTERS` counters, then the overflow flags word. */
  stats: GPUBuffer
  /** The feedback status: [message id, free pages, pressure bias bits]. */
  feedback: GPUBuffer
  /** The per-page dispatcher ids, sorted by bin. */
  perPageIds: GPUBuffer
  /** 2·poolPages + 1 words per list. */
  pagesToClear: GPUBuffer
  /** Indirect dispatch args, two sets in the clears' (16, pages, 1) form: the clears' and the merge's, then
   *  the edge bounds' build. */
  clearArgs: GPUBuffer
  /** The nearest and the farthest depth of every 4×4 texels of slice 0, two words a tile
   *  (`edgeBoundsWgsl.ts`): none for classic maps. */
  edgeBounds: GPUBuffer
  /** Whether the cache data is available: prev buffers hold a frame extracted with caching on
   *  (`keepPagedShadowFrame`). */
  prevFrameKept: boolean
  /** The prefiltered distant shadow's buffers, where the layout asks them. */
  filterable?: PagedShadowFilterable
  /** Extraction point: the frame just rendered becomes `prev`. */
  swapFrames(): void
  /** The set's buffers and textures, to free: those its tables take (`growPagedShadowTables`), and the
   *  rest. */
  made: { tables: PagedShadowMade[]; rest: PagedShadowMade[] }
  /** What the passes made for this set and hold while it lives, each freed by its own release
   *  with the set (`destroyEnginePagedShadow`): the projection's view uniform and blue noise
   *  (`releasePagedShadowProjection`), the raster's context (`releasePagedShadowRender`), the page management's
   *  (`releasePagedShadowPageManagement`), the shadow changes' stale (`releasePagedShadowInvalidation`), the
   *  occlusion pyramid's build (`releasePagedShadowOcclusion`), the compute throttle's buffers. */
  projection?: PagedShadowProjectionState
  render?: PagedShadowRenderContext
  pageManagement?: PagedShadowPageManagementContext
  occlusionPass?: PagedShadowOcclusionContext
  invalidation?: PagedShadowCastState
  /** The compute throttle's buffers, made on the first throttled frame (`throttle.ts`,
   *  `releasePagedShadowThrottle`). */
  throttle?: PagedShadowThrottleState
  destroy(): void
  bytes: number
}

/**
 * The WGSL function `name` giving the word of pool texel t = (x, y) in its slice: page by page.
 * Page (px, py) fills the words [k·P², (k+1)·P²), k = (py << R) | px, P the page side and R =
 * `poolRowShift` = log2(pages a row), passed as `rowShift`, its WGSL expression (a literal
 * of the layout, or the uniform where a module is built without one); the page's texels row by
 * row inside. Two texels one row apart in a page are one page row of words apart (512 bytes),
 * where a slice laid row by row put them a whole pool row apart (64 KiB at 128 pages a row).
 * A buffer has no driver tiling; it is laid out as this says.
 */
function pagedShadowPoolTexelIndexWgsl(name: string, rowShift: string) {
  const L = PAGED_SHADOW_LOG2_PAGE,
    M = PAGED_SHADOW_PAGE_TEXELS - 1
  return wgslBlock(
    `pagedShadowPoolTexelIndexWgsl(${name}, ${rowShift})`,
    [],
    `fn ${name}(t:vec2u)->u32{return ((((t.y>>${L}u)<<${rowShift})|(t.x>>${L}u))<<${2 * L}u)|((t.y&${M}u)<<${L}u)|(t.x&${M}u);}`,
  )
}

const S = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC

/** What a set makes: buffers, and the occlusion's textures. */
type PagedShadowMade = GPUBuffer | GPUTexture

/** Makes `size` bytes labelled `pagedShadow.<label>`, into `into`. */
const makeBuffer = (
  device: GPUDevice,
  into: PagedShadowMade[],
  label: string,
  size: number,
  usage = S(),
) => {
  const b = device.createBuffer({ label: `pagedShadow.${label}`, size: bufferBytes(size), usage })
  into.push(b)
  return b
}

/** Both frames' buffers and those sized by the maps, of `layout`, made into `made`, and with the
 *  occlusion both frame sets' kept tables. */
function createPagedShadowTables(
  device: GPUDevice,
  layout: PagedShadowLayout,
  made: PagedShadowMade[],
) {
  const buffer = (label: string, size: number, usage?: GPUBufferUsageFlags) =>
    makeBuffer(device, made, label, size, usage)
  const frameSizes = frameBufferSizes(layout)
  // Frame `k`'s buffers; the second frame takes the first's shared members, made once. The
  // uniforms are a copy source, as every member a table growth carries (`growPagedShadowTables`).
  const uniform = GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
  const frame = (k: number, first?: PagedShadowFrameBuffers) => {
    const buffers = {} as PagedShadowFrameBuffers
    for (const [member, size] of Object.entries(frameSizes) as [
      keyof PagedShadowFrameBuffers,
      number,
    ][]) {
      const shared = SHARED_FRAME_MEMBERS.has(member)
      buffers[member] =
        first && shared
          ? first[member]
          : member === 'uniforms'
            ? buffer(`${member}${k}`, size, uniform)
            : buffer(shared ? member : `${member}${k}`, size)
    }
    return buffers
  }
  const first = frame(0)
  const frames: [PagedShadowFrameBuffers, PagedShadowFrameBuffers] = [first, frame(1, first)]
  const sizes = tableBufferSizes(layout)
  const textures: GPUTexture[] = []
  const kept = layout.occlusion ? createKeptTables(device, layout, textures) : undefined
  appendAll(made, textures)
  return {
    frames,
    nextMaps: buffer('nextMaps', sizes.nextMaps),
    perPageIds: buffer('perPageIds', sizes.perPageIds),
    kept,
    history: layout.prefilteredDistant ? filterableHistory(device, layout, buffer) : undefined,
  }
}

/** The history of the prefiltered distant shadow of `layout`, its header written: the regions' words
 *  and no blend, the history not valid yet. */
function filterableHistory(
  device: GPUDevice,
  layout: PagedShadowLayout,
  buffer: (label: string, size: number) => GPUBuffer,
) {
  const history = buffer('filterableHistory', filterableHistoryBytes(layout))
  device.queue.writeBuffer(
    history,
    0,
    pagedShadowHistoryHeader(pagedShadowHistoryLayout(layout), 0),
  )
  return history
}

/** The prefiltered distant shadow's buffers of `layout`, around the `history` the tables made. */
function createFilterable(
  device: GPUDevice,
  layout: PagedShadowLayout,
  history: GPUBuffer,
  buffer: (label: string, size: number, usage?: GPUBufferUsageFlags) => GPUBuffer,
): PagedShadowFilterable {
  const sizes = filterableBufferSizes(layout)
  // The empty form of the arguments, copied over them each frame.
  const copy = GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
  const argsInit = buffer('filterableArgsInit', sizes.argsInit, copy)
  device.queue.writeBuffer(argsInit, 0, new Uint32Array(PAGED_SHADOW_FILTER_ARGS_INIT))
  return {
    separate: [
      buffer('filterableSeparate0', sizes.separate),
      buffer('filterableSeparate1', sizes.separate),
    ],
    merged: buffer('filterableMerged', sizes.merged),
    args: buffer('filterableArgs', sizes.args, GPUBufferUsage.INDIRECT | S()),
    argsInit,
    pages: buffer('filterablePages', sizes.pages),
    history,
    historyValid: false,
    active: false,
  }
}

export function createPagedShadowResources(
  device: GPUDevice,
  options: PagedShadowResourceOptions,
): PagedShadowResources {
  const layout = pagedShadowLayout(options)
  const tableBuffers: PagedShadowMade[] = [],
    rest: PagedShadowMade[] = []
  const buffer = (label: string, size: number, usage?: GPUBufferUsageFlags) =>
    makeBuffer(device, rest, label, size, usage)
  const { frames, nextMaps, perPageIds, kept, history } = createPagedShadowTables(
    device,
    layout,
    tableBuffers,
  )

  // The overdraw view's slice, after the two the readers bind (index `PAGED_SHADOW_POOL_SLICES`).
  const pagePool = Array.from(
    { length: PAGED_SHADOW_POOL_SLICES + (layout.overdraw ? 1 : 0) },
    (_, s) => buffer(`pagePool${s}`, poolSliceBytes(layout)),
  )

  const indirect = GPUBufferUsage.INDIRECT | S()
  const once = setBufferSizes(layout)
  const res: PagedShadowResources = {
    layout,
    frames,
    current: frames[0],
    prev: frames[1],
    poolPageInfo: buffer('poolPageInfo', once.poolPageInfo),
    rasterMarks: buffer('rasterMarks', once.rasterMarks),
    nextMaps,
    pagePool,
    occlusion: layout.occlusion ? createOcclusion(device, layout, buffer, rest) : undefined,
    kept,
    stats: buffer('stats', once.stats),
    feedback: buffer('feedback', once.feedback),
    perPageIds,
    pagesToClear: buffer('pagesToClear', once.pagesToClear),
    clearArgs: buffer('clearArgs', once.clearArgs, indirect),
    edgeBounds: buffer('edgeBounds', once.edgeBounds),
    prevFrameKept: false,
    filterable: history && createFilterable(device, layout, history, buffer),
    swapFrames() {
      const c = res.current
      res.current = res.prev
      res.prev = c
    },
    made: { tables: tableBuffers, rest },
    destroy() {
      for (const b of [...res.made.tables, ...res.made.rest]) b.destroy()
    },
    bytes: madeBytesOf(tableBuffers) + madeBytesOf(rest),
  }
  return res
}

/** The index, 0 or 1, of the frame set `res` is in: `current` is `frames[parity]`. What a frame writes
 *  beside the set (`throttle.ts`) takes its turns by it. */
export const pagedShadowFrameParity = (
  res: Pick<PagedShadowResources, 'current' | 'frames'>,
): 0 | 1 => (res.current === res.frames[0] ? 0 : 1)

/** The members a frame reads as the previous one's, none shared: what a table growth carries. */
const CARRIED_MEMBERS = [
  'uniforms',
  'pageMarks',
  'pageRequests',
  'mappedRects',
  'projectionData',
  'freePages',
] as const

/**
 * The tables of `res` grown in place to `options` — more table blocks, the receiver cover of more
 * suns, more map slots —, the pool and every buffer it sizes kept: the same pages, and their cache. The previous
 * frame's members are copied whole into the new ones' prefix: a map's record and the rows its
 * table origin names stay where they were, as the page table's width is fixed, and
 * the pass that reads the previous frame's levels reads them by that frame's own uniforms, carried
 * too (`PAGED_SHADOW_INVALIDATION_SPECS`). The shared members, cleared before each read, and the buffers
 * the plan writes every frame are not carried. Only the old tables are freed. `undefined`, and
 * nothing made, when `options` asks no more than `res` holds. A refused buffer leaves `res` as it
 * was (the caller's `constructGpuResources` frees what was made).
 */
export function growPagedShadowTables(
  device: GPUDevice,
  res: PagedShadowResources,
  options: PagedShadowResourceOptions,
): PagedShadowLayout | undefined {
  const held = res.layout
  const layout = pagedShadowLayout({ ...options, poolPages: held.poolPages })
  if (
    layout.fullMapCapacity <= held.fullMapCapacity &&
    layout.coverWords <= held.coverWords &&
    layout.mapSlots <= held.mapSlots
  )
    return undefined
  const { made } = res
  const tableBuffers: PagedShadowMade[] = []
  const tables = createPagedShadowTables(device, layout, tableBuffers)
  pendingMade(device, tableBuffers, madeBytesOf(tableBuffers), () => {
    const parity = pagedShadowFrameParity(res)
    const prev = tables.frames[1 - parity]
    const encoder = device.createCommandEncoder({ label: 'pagedShadow.growTables' })
    for (const member of CARRIED_MEMBERS) {
      encoder.copyBufferToBuffer(res.prev[member], 0, prev[member], 0, res.prev[member].size)
      // An upload that sends only what changed (`writeChanged`) knows what the copy holds.
      writeChangedCopy(res.prev[member], prev[member])
    }
    // The previous frame's kept tables too: the occlusion's first cull reads them.
    if (res.kept && tables.kept)
      encodeKeptCarry(encoder, res.kept[1 - parity], tables.kept[1 - parity])
    device.queue.submit([encoder.finish()])
    const held = made.tables
    made.tables = tableBuffers
    res.layout = layout
    res.frames = tables.frames
    res.current = tables.frames[parity]
    res.prev = prev
    res.nextMaps = tables.nextMaps
    res.perPageIds = tables.perPageIds
    res.kept = tables.kept
    // The history is laid by the new tables: it holds no frame yet.
    if (res.filterable && tables.history) {
      res.filterable.history = tables.history
      res.filterable.historyValid = false
    }
    res.bytes = madeBytesOf(tableBuffers) + madeBytesOf(made.rest)
    return held
  }).commit()
  return layout
}

// ---- Binding builder ------------------------------------------------------------------------

/** 'atomic' declares array<atomic<...>> (atomic or / min / max / add users). */
type PagedShadowAccess = 'read' | 'read_write' | 'atomic'

type PagedShadowBindingResource =
  | 'uniforms'
  | 'pageTable'
  | 'pageMarks'
  | 'receiverCover'
  | 'pageRequests'
  | 'staleRects'
  | 'mappedRects'
  | 'projectionData'
  | 'freePages'
  | 'poolPageInfo'
  | 'rasterMarks'
  | 'nextMaps'
  | 'pagePool'
  | 'overdrawSlice'
  | 'stats'
  | 'feedback'
  | 'perPageIds'
  | 'pagesToClear'
  | 'clearArgs'
  | 'edgeBounds'
  | FilterableResource

export interface PagedShadowBindingSpec {
  resource: PagedShadowBindingResource
  /** First binding number; the pool takes `slices` consecutive numbers. */
  binding: number
  /** The pool: the slices bound, from the first (`PAGED_SHADOW_POOL_SLICES` unless given). */
  slices?: number
  access?: PagedShadowAccess
  /** Previous-frame buffer of a double-buffered resource (`filterableSeparate`: the other of the two). */
  prev?: boolean
  /** WGSL variable name; default `pagedShadow<Resource>` (`pagedShadowPrev<Resource>` for prev), uniforms `pagedShadow`/`pagedShadowPrev`. */
  name?: string
}

/** The prefiltered distant shadow's buffer each binding resource names (`PagedShadowFilterable`): the
 *  separable pool the frame's parity writes, or with `prev` the other. */
type FilterableBuffer = (
  res: PagedShadowResources,
  f: PagedShadowFilterable,
  prev?: boolean,
) => GPUBuffer
const FILTERABLE_BUFFERS = {
  filterableSeparate: (res, f, prev) => f.separate[pagedShadowFrameParity(res) ^ (prev ? 1 : 0)],
  filterableMerged: (_, f) => f.merged,
  filterableArgs: (_, f) => f.args,
  filterablePages: (_, f) => f.pages,
  filterableHistory: (_, f) => f.history,
} satisfies Record<string, FilterableBuffer>
type FilterableResource = keyof typeof FILTERABLE_BUFFERS
const FILTERABLE_RESOURCES = new Set<PagedShadowBindingResource>(
  Object.keys(FILTERABLE_BUFFERS) as FilterableResource[],
)

const FRAME_RESOURCES = new Set<PagedShadowBindingResource>([
  'uniforms',
  'pageTable',
  'pageMarks',
  'receiverCover',
  'pageRequests',
  'staleRects',
  'mappedRects',
  'projectionData',
  'freePages',
])

/** Resources read through `<name>Load(index)` (2D tables and flat u32 arrays). */
const U32_TABLES = new Set<PagedShadowBindingResource>([
  'pageTable',
  'pageMarks',
  'receiverCover',
  'pageRequests',
  'rasterMarks',
  'stats',
  'feedback',
  'perPageIds',
  'pagesToClear',
  'clearArgs',
  'edgeBounds',
  ...FILTERABLE_RESOURCES,
])

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

function varName(spec: PagedShadowBindingSpec) {
  if (spec.name) return spec.name
  if (spec.resource === 'uniforms') return spec.prev ? 'pagedShadowPrev' : 'pagedShadow'
  if (spec.resource === 'pagePool') return 'pagedShadowPool'
  if (spec.resource === 'overdrawSlice') return 'pagedShadowOverdraw'
  return (spec.prev ? 'pagedShadowPrev' : 'pagedShadow') + cap(spec.resource)
}

function elementType(resource: PagedShadowBindingResource, atomic: boolean) {
  switch (resource) {
    case 'staleRects':
    case 'mappedRects':
      // Atomic users address .x/.y/.z/.w as 4·rect + component (atomic min / max).
      return atomic ? 'atomic<u32>' : 'vec4u'
    case 'projectionData':
      return 'PagedShadowProjectionRecord'
    case 'poolPageInfo':
      return 'PagedShadowPoolPageInfo'
    case 'nextMaps':
      return 'PagedShadowNextMap'
    default:
      return atomic ? 'atomic<u32>' : 'u32'
  }
}

/** The fragment declaring the struct a resource's elements are (`elementType`). */
const STRUCT_OF: Partial<Record<PagedShadowBindingResource, WgslDecl>> = {
  projectionData: PAGED_SHADOW_PROJECTION_DATA_WGSL,
  poolPageInfo: PAGED_SHADOW_STRUCTS_WGSL,
  nextMaps: PAGED_SHADOW_STRUCTS_WGSL,
}

/**
 * WGSL declarations (and loaders) for `specs` in `group`. Emits, per u32 table named N:
 * `fn NLoad(i:u32)->u32`, plus `NStore(i,v)` when writable and `NOr(i,v)->u32` when atomic.
 * The pool emits `pagedShadowPoolLoad(texel:vec2u,slice:u32)->u32`, and when writable `pagedShadowPoolStore`,
 * and when atomic `pagedShadowPoolAtomicMax(texel,slice,value)` (the raster's atomic max: a value no
 * greater than the word already held writes nothing, the word being the same).
 * The block lists the structs its bindings name (`PAGED_SHADOW_UNIFORMS_WGSL`, `PAGED_SHADOW_PROJECTION_DATA_WGSL`,
 * `PAGED_SHADOW_STRUCTS_WGSL`). The pool's load is a declaration of its own (`pagedShadowPoolLoadOf`), which the
 * projection sample lists (`pagedShadowProjectionSampleWgsl`).
 */
export function pagedShadowBindingsWgsl(
  group: number,
  specs: readonly PagedShadowBindingSpec[],
  layout: PagedShadowLayout,
) {
  const out: string[] = []
  const deps = new Set<WgslDecl>()
  for (const spec of specs) {
    // Both frames hold one buffer of a shared member: its previous frame's content is gone.
    if (spec.prev && SHARED_FRAME_MEMBERS.has(spec.resource))
      throw new Error(`PAGED_SHADOW: ${spec.resource} keeps no previous frame`)
    const access = spec.access ?? 'read'
    const atomic = access === 'atomic'
    const space = access === 'read' ? 'storage,read' : 'storage,read_write'
    const name = varName(spec)
    if (spec.resource === 'uniforms') {
      deps.add(PAGED_SHADOW_UNIFORMS_WGSL)
      out.push(
        `@group(${group}) @binding(${spec.binding}) var<uniform> ${name}:PagedShadowUniforms;`,
      )
      continue
    }
    if (spec.resource === 'pagePool') {
      deps.add(pagedShadowPoolWgsl(group, spec, layout).accessors)
      continue
    }
    if (spec.resource === 'overdrawSlice') {
      deps.add(pagedShadowOverdrawWgsl(group, spec, layout))
      continue
    }
    const struct = STRUCT_OF[spec.resource]
    if (struct) deps.add(struct)
    out.push(
      `@group(${group}) @binding(${spec.binding}) var<${space}> ${name}:array<${elementType(spec.resource, atomic)}>;`,
    )
    if (U32_TABLES.has(spec.resource)) {
      out.push(
        atomic
          ? `fn ${name}Load(i:u32)->u32{return atomicLoad(&${name}[i]);}\nfn ${name}Store(i:u32,v:u32){atomicStore(&${name}[i],v);}\nfn ${name}Or(i:u32,v:u32)->u32{return atomicOr(&${name}[i],v);}`
          : access === 'read_write'
            ? `fn ${name}Load(i:u32)->u32{return ${name}[i];}\nfn ${name}Store(i:u32,v:u32){${name}[i]=v;}`
            : `fn ${name}Load(i:u32)->u32{return ${name}[i];}`,
      )
    }
  }
  return wgslBlock(
    `pagedShadowBindingsWgsl(${group}, ${JSON.stringify(specs)}, ${layoutKey(layout)})`,
    [...deps],
    out.join('\n'),
  )
}

/** Whether `device` takes a ninth storage buffer a shader stage: the page management's counters
 *  (`pagedShadowCountersOn`) and the software raster's projection data (`pagedShadowViewsLaid`) are bound where it does. */
export const pagedShadowNinthStorage = (device: Pick<GPUDevice, 'limits'>) =>
  grantsStageStorage(device, 'compute', 9)

/** The layout's number a module's text reads: the pool's row shift. */
const layoutKey = (layout: PagedShadowLayout) => `${layout.poolRowShift}`

/**
 * The layout a reader outside the paged shadow map passes (the translucent layers) is compiled for, before any
 * pool is granted: the pool's row shift is every pool's, whatever its pages, so its text is every
 * granted pool's too. Such a reader binds the slice it reads in one binding, as its layout
 * declares it.
 */
export const PAGED_SHADOW_FORWARD_LAYOUT = pagedShadowLayout({
  fullMapCapacity: 0,
  coverMode: 'none',
})

/** The slices a pool spec binds. */
const slicesOf = (spec: PagedShadowBindingSpec) => spec.slices ?? PAGED_SHADOW_POOL_SLICES

/** The pool's `<name>Load` of `specs`' page pool in `group` (`pagedShadowBindingsWgsl`): what a fragment
 *  that reads the pool lists. */
export function pagedShadowPoolLoadOf(
  group: number,
  specs: readonly PagedShadowBindingSpec[],
  layout: PagedShadowLayout,
) {
  const spec = specs.find((s) => s.resource === 'pagePool')
  if (!spec) throw new Error('paged shadow map: no page pool among the bindings')
  return pagedShadowPoolWgsl(group, spec, layout).load
}

/** Each pool's declarations, built once per binding, access, slices and layout numbers: the
 *  bindings and `pagedShadowPoolLoadOf` share them. */
const pools = new Map<string, { load: WgslDecl; accessors: WgslDecl }>()

function pagedShadowPoolWgsl(
  group: number,
  spec: PagedShadowBindingSpec,
  layout: PagedShadowLayout,
) {
  const access = spec.access ?? 'read',
    name = varName(spec),
    slices = slicesOf(spec)
  const key = `${name}(${group}, ${spec.binding}, ${access}, ${slices}, ${layoutKey(layout)})`
  let pool = pools.get(key)
  if (!pool)
    pools.set(key, (pool = buildPool(key, group, spec.binding, access, slices, layout, name)))
  return pool
}

/**
 * The pool's accessors over `slices` slices, one buffer each, from binding `first`: a texel's word
 * (`pagedShadowPoolTexelIndexWgsl`) read in the buffer of its slice, the switch choosing the slice alone.
 */
function buildPool(
  key: string,
  group: number,
  first: number,
  access: PagedShadowAccess,
  slices: number,
  layout: PagedShadowLayout,
  name: string,
) {
  const atomic = access === 'atomic'
  const space = access === 'read' ? 'storage,read' : 'storage,read_write'
  const vars = Array.from({ length: slices }, (_, s) => `${name}${s}`)
  const lines = vars.map(
    (v, s) =>
      `@group(${group}) @binding(${first + s}) var<${space}> ${v}:array<${atomic ? 'atomic<u32>' : 'u32'}>;`,
  )
  // One accessor: the texel's word, \`body\` on its slice's array at \`i\`.
  const select = ` let i=${name}TexelIndex(t);\n switch(slice){`
  const accessor = (signature: string, body: (v: string) => string, otherwise: string) =>
    `fn ${name}${signature}{\n${select}\n${vars
      .map((v, k) => ` case ${k}u:{${body(v)}}`)
      .join('\n')}\n default:{${otherwise}}\n }\n}`
  // Texture2DArray texel (x, y, slice): its word in the slice, page by page.
  const load = wgslFn(
    `${name}Load`,
    [
      wgslBlock(`${key} bindings`, [], lines.join('\n')),
      pagedShadowPoolTexelIndexWgsl(`${name}TexelIndex`, `${layout.poolRowShift}u`),
    ],
    accessor(
      'Load(t:vec2u,slice:u32)->u32',
      (v) => (atomic ? `return atomicLoad(&${v}[i]);` : `return ${v}[i];`),
      'return 0u;',
    ),
  )
  const rest: string[] = []
  if (access !== 'read')
    rest.push(
      accessor(
        'Store(t:vec2u,slice:u32,value:u32)',
        (v) => (atomic ? `atomicStore(&${v}[i],value);` : `${v}[i]=value;`),
        '',
      ),
    )
  if (atomic)
    rest.push(
      accessor(
        'AtomicMax(t:vec2u,slice:u32,value:u32)',
        // A word only grows: one already at least \`value\` stays as the max would leave it.
        (v) => `if(atomicLoad(&${v}[i])<value){atomicMax(&${v}[i],value);}`,
        '',
      ),
    )
  return { load, accessors: wgslBlock(`${key} accessors`, [load], rest.join('\n')) }
}

/**
 * The overdraw slice of the pool (`overdrawSlice`, index `PAGED_SHADOW_POOL_SLICES`) in `group`: a word a pool texel, laid as the other slices are. Writable (`atomic`), `pagedShadowOverdrawAdd(t)` counts one more
 * draw of the texel; read-only, `pagedShadowOverdrawLoad(t)` gives the count.
 */
function pagedShadowOverdrawWgsl(
  group: number,
  spec: PagedShadowBindingSpec,
  layout: PagedShadowLayout,
) {
  const counting = spec.access === 'atomic'
  const decl = counting
    ? `@group(${group}) @binding(${spec.binding}) var<storage,read_write> pagedShadowOverdraw:array<atomic<u32>>;\nfn pagedShadowOverdrawAdd(t:vec2u){atomicAdd(&pagedShadowOverdraw[pagedShadowOverdrawTexelIndex(t)],1u);}`
    : `@group(${group}) @binding(${spec.binding}) var<storage,read> pagedShadowOverdraw:array<u32>;\nfn pagedShadowOverdrawLoad(t:vec2u)->u32{return pagedShadowOverdraw[pagedShadowOverdrawTexelIndex(t)];}`
  return wgslBlock(
    `pagedShadowOverdrawWgsl(${group}, ${spec.binding}, ${counting}, ${layoutKey(layout)})`,
    [pagedShadowPoolTexelIndexWgsl('pagedShadowOverdrawTexelIndex', `${layout.poolRowShift}u`)],
    decl,
  )
}

/** Number of binding slots a spec consumes. */
const pagedShadowBindingCount = (spec: PagedShadowBindingSpec) =>
  spec.resource === 'pagePool' ? slicesOf(spec) : 1

/** Bind group layout entries matching `pagedShadowBindingsWgsl`. */
export function pagedShadowBindGroupLayoutEntries(
  specs: readonly PagedShadowBindingSpec[],
  visibility: GPUShaderStageFlags,
): GPUBindGroupLayoutEntry[] {
  const out: GPUBindGroupLayoutEntry[] = []
  for (const spec of specs) {
    const type: GPUBufferBindingType =
      spec.resource === 'uniforms'
        ? 'uniform'
        : (spec.access ?? 'read') === 'read'
          ? 'read-only-storage'
          : 'storage'
    for (let k = 0; k < pagedShadowBindingCount(spec); k++)
      out.push({ binding: spec.binding + k, visibility, buffer: { type } })
  }
  return out
}

/** Bind group entries matching `pagedShadowBindingsWgsl`, using `res.current` / `res.prev` at call time. */
export function pagedShadowBindGroupEntries(
  res: PagedShadowResources,
  specs: readonly PagedShadowBindingSpec[],
): GPUBindGroupEntry[] {
  const out: GPUBindGroupEntry[] = []
  for (const spec of specs) {
    if (spec.resource === 'pagePool') {
      res.pagePool
        .slice(0, slicesOf(spec))
        .forEach((buffer, k) => out.push({ binding: spec.binding + k, resource: { buffer } }))
      continue
    }
    if (spec.resource === 'overdrawSlice') {
      out.push({
        binding: spec.binding,
        resource: { buffer: res.pagePool[PAGED_SHADOW_POOL_SLICES]! },
      })
      continue
    }
    const buffer = FRAME_RESOURCES.has(spec.resource)
      ? (spec.prev ? res.prev : res.current)[spec.resource as keyof PagedShadowFrameBuffers]
      : FILTERABLE_RESOURCES.has(spec.resource)
        ? filterableBuffer(res, spec as PagedShadowBindingSpec & { resource: FilterableResource })
        : (res[spec.resource as keyof PagedShadowResources] as GPUBuffer)
    out.push({ binding: spec.binding, resource: { buffer } })
  }
  return out
}

/** A bind group of `layout` over the tables `specs` name (`pagedShadowBindGroupEntries`), the `extra` entries after them. */
export const pagedShadowSpecGroup = (
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  res: PagedShadowResources,
  specs: readonly PagedShadowBindingSpec[],
  label?: string,
  extra: readonly GPUBindGroupEntry[] = [],
) =>
  device.createBindGroup({
    label,
    layout,
    entries: [...pagedShadowBindGroupEntries(res, specs), ...extra],
  })

/** The prefiltered distant shadow's buffer a spec names. */
function filterableBuffer(
  res: PagedShadowResources,
  spec: PagedShadowBindingSpec & { resource: FilterableResource },
) {
  if (!res.filterable)
    throw new Error(
      `PAGED_SHADOW: ${spec.resource} bound by a set without the prefiltered distant shadow`,
    )
  const bufferOf: FilterableBuffer = FILTERABLE_BUFFERS[spec.resource]
  return bufferOf(res, res.filterable, spec.prev)
}

/** What a family builds over the tables of a frame set (`pagedShadowPerFrameSet`): the identity of what
 *  it named — the set, and what else its groups bind —, of depth two, the two sets taking turns,
 *  and what was made at each of its slots. */
export interface PagedShadowPerFrameSet<T> {
  identity: WebgpuBindIdentity
  slots: T[]
}

/** A family's holder of what it builds over the frame sets (`pagedShadowPerFrameSet`). */
export const pagedShadowFrameSetHeld = <T>(): PagedShadowPerFrameSet<T> => ({
  identity: createWebgpuBindIdentity(2),
  slots: [],
})

/** What `make(res, arg)` builds over the tables of the frame set `res.current` and over `also`
 *  — what else its groups bind —, kept in `held` (`createWebgpuBindIdentity`): made again only when
 *  one of them moved, the two sets in turn each held; a set made again (`growPagedShadowTables`), or
 *  another `also`, makes its own. `make` and `arg` are the caller's own, so that a frame allocates
 *  nothing to ask. */
export function pagedShadowPerFrameSet<T, A>(
  held: PagedShadowPerFrameSet<T>,
  res: PagedShadowResources,
  make: (res: PagedShadowResources, arg: A) => T,
  arg: A,
  also?: unknown,
) {
  const { identity, slots } = held
  identity.next[0] = res.current
  identity.next[1] = also
  if (identity.moved()) slots[identity.slot] = make(res, arg)
  return slots[identity.slot]
}
