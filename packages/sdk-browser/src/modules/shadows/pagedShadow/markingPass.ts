/**
 * Page marking (step 3): its dispatches recorded into the compute pass the caller opened, after the
 * pool page address update (`encodePagedShadowPageCarry`), in this order, each seeing
 * the writes of those before it:
 *   clear the page requests → clear the receiver cover → clear the raster marks (the pages' dirty
 *   flags) → init the page rect bounds → clear the page table and its flags (each clear a walk of the
 *   maps' pages, `pagedShadowResetPageTableWgsl`) → prune the light grid → mark the coarse pages → generate
 *   the page marks from the pixels (GBuffer).
 * The caller clears the stats before the pass.
 * The light grid is pruned (`pagedShadowPruneLightGrid`, `projection/lightGridWgsl.ts`) into the shadowed
 * lights' grid after the clears: the pixel and froxel passes walk only the lights that have a map, and stop at
 * the first single-page light, which the coarse marking marks; the projection reads the same grid.
 * The blended surfaces and the water, which the deferred buffers do not hold, are marked after it by a render pass that draws them
 * (`encodeLayerMarks`, `layerMarks/layerMarksPass.ts`), whichever of the pixels or the froxels marks the others.
 *
 * Per-page passes (the page table clears) go through a per-page dispatcher: ids
 * binned by their finest mip level (`pagedShadowCachePerPageBins`), uploaded into `res.perPageIds`, one dispatch per
 * non-empty bin, the bin's (offset, count, pitch, thread-per-id) in a dynamic-offset uniform.
 *
 * Pipelines are cached per device and per shader text; bind groups once per frame set (`res.current`,
 * the two in turn), the pixel pass's view group again only when a resource of the view moved.
 */
import {
  HELD_PAGES_ENTRY,
  HELD_PAGES_SPECS,
  pagedShadowHeldPagesWgsl,
} from './layerMarks/heldPagesWgsl.ts'
import { LIGHT_KIND } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  PAGED_SHADOW_GROUP_WIDTH,
  PAGED_SHADOW_MIPS,
  pagedShadowWriteDepthFromDeviceZ,
} from '../../../lighting/shadows/pagedShadow/constants.ts'
import type { PagedShadowCacheManager } from './cacheManager.ts'
import { copyMatrix4, negateColumnMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { writeSplitDouble } from '../../../../../math/src/float/splitDouble.ts'
import {
  pagedShadowBindGroupEntries,
  pagedShadowBindGroupLayoutEntries,
  type PagedShadowBindingSpec,
  pagedShadowFrameSetHeld,
  pagedShadowSpecGroup,
  type PagedShadowResources,
  pagedShadowPerFrameSet,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { bufferEntry, resourceEntry } from '../../../gpu/bind/liveEntries.ts'
import {
  COMPUTE,
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../../gpu/core/computeBindings.ts'
import {
  pagedShadowComputePipe,
  type PagedShadowComputePipe,
} from '../../../lighting/shadows/pagedShadow/passKit.ts'
import {
  PAGED_SHADOW_SAMPLE_MARKING_BINDING,
  PAGED_SHADOW_SAMPLE_MARKING_ENTRY,
  pagedShadowSampleMarkingWgsl,
} from '../../../lighting/lightSampling/pagedShadowSampleMarkingWgsl.ts'
import { SAMPLED_BINDINGS } from '../../../lighting/lightSampling/bindings.ts'
import {
  PAGED_SHADOW_LIGHT_GRID_GROUP,
  PAGED_SHADOW_PRUNE_BINDING,
  PAGED_SHADOW_PRUNE_LIGHT_GRID_ENTRY,
  pagedShadowPruneLightGridWgsl,
} from '../../../lighting/shadows/pagedShadow/projection/lightGridWgsl.ts'
import { writeChanged, writeChangedSlots } from '../../../gpu/core/writeChanged.ts'
import {
  PAGED_SHADOW_CLEAR_RASTER_MARKS_SPECS,
  PAGED_SHADOW_CLEAR_SPECS,
  PAGED_SHADOW_COARSE_SPECS,
  PAGED_SHADOW_INIT_RECT_SPECS,
  PAGED_SHADOW_MARK_PIXELS_GROUP_XY,
  PAGED_SHADOW_MARKING_BINDING,
  PAGED_SHADOW_STRANDS_MARKING_BINDING,
  PAGED_SHADOW_PER_PAGE_GROUP_XY,
  PAGED_SHADOW_PIXELS_SPECS,
  pagedShadowResetPageTableWgsl,
  pagedShadowPixelPageMarkingWgsl,
  pagedShadowPageRectInitWgsl,
  pagedShadowClearRasterMarksWgsl,
  pagedShadowCoarseMarkingWgsl,
  pagedShadowDenseMarkingWgsl,
  PAGED_SHADOW_DENSE_ENTRY_WORDS,
  PAGED_SHADOW_DENSE_GROUPS_ACROSS,
  pagedShadowMarkingClears,
  type PagedShadowClearStep,
} from '../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { DENSE_MAX_ENTRIES } from '../classic/denseEntries.ts'
import type { AtlasPlan } from '../../../lighting/shadows/classic/atlas/atlasPlan.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { uniformSlots, type UniformSlots } from '../../../session/memory/pools.ts'
import {
  PER_PAGE_SLOTS,
  PAGED_SHADOW_MARKING_PARAMS_BYTES,
  PAGED_SHADOW_PER_PAGE_BIN_COUNT,
} from '../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import { dispatchGrid, dispatchRows } from '../../../gpu/dispatch/grid.ts'
import type { PagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import type { PagedShadowInputType } from '../../../lighting/shadows/pagedShadow/inputType.ts'
import type { HairShadowSource } from '../../hair/view/engine.ts'
import { HAIR_ALL_TILES_DISPATCH } from '../../hair/visibility/engine.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import {
  FROXEL_ARGS_ENTRY,
  FROXEL_ARGS_WGSL,
  FROXEL_BUILD_ENTRY,
  FROXEL_BUILD_WGSL,
} from './froxel/froxelBuildWgsl.ts'
import {
  createFroxelMarking,
  type FroxelMarking,
  FROXEL_ARGS_LABEL,
  FROXEL_MARK_LABEL,
  FROXEL_BUILD_LABEL,
  type FroxelMarkContext,
  type FroxelPipes,
  type TablesGroup,
} from './froxel/froxelMarking.ts'
import { releaseSized, sizedTexture, type SizedTexture } from '../../../gpu/core/sizedTexture.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'
import { FROXEL_MARK_ENTRY, pagedShadowFroxelPageMarkingWgsl } from './froxel/froxelMarkWgsl.ts'

// ---- The per-page dispatcher ------------------------------------------------------------------

/** Bins: 1 (8x8 groups), small (4x4), medium (1x1), and one thread per id (0). */
const PAGED_SHADOW_PER_PAGE_BIN_GRID = [8, 4, 1, 0] as const

/** The bin of a map by its finest mip: the pages its walk covers. */
function pagedShadowPerPageBin(finestMip: number) {
  if (finestMip < 6) return Math.floor(finestMip / 2)
  return PAGED_SHADOW_PER_PAGE_BIN_COUNT - 1
}

export interface PagedShadowPerPageBin {
  offset: number
  count: number
}

/** Both dispatchers of the marking pass, ids concatenated: all, then directional only. */
interface PagedShadowPerPageBins {
  ids: Uint32Array<ArrayBuffer>
  all: PagedShadowPerPageBin[]
  directionalOnly: PagedShadowPerPageBin[]
}

/** One entry of the projection data upload loop. */
interface PagedShadowPerPageEntry {
  id: number
  finestMip: number
  directional: boolean
}

/** Bins `count` of `entries` (only the directional ones when `directionalOnly`) into `bins`, their
 *  ids into `ids` from `base`, in bin order (a counting sort). */
function countingSort(
  entries: readonly PagedShadowPerPageEntry[],
  count: number,
  directionalOnly: boolean,
  base: number,
  bins: PagedShadowPerPageBin[],
  ids: Uint32Array,
) {
  for (const bin of bins) bin.count = 0
  for (let k = 0; k < count; k++) {
    const e = entries[k]
    if (!directionalOnly || e.directional) bins[pagedShadowPerPageBin(e.finestMip)].count++
  }
  let offset = base
  for (const bin of bins) {
    bin.offset = offset
    offset += bin.count
    bin.count = 0
  }
  for (let k = 0; k < count; k++) {
    const e = entries[k]
    if (directionalOnly && !e.directional) continue
    const bin = bins[pagedShadowPerPageBin(e.finestMip)]
    ids[bin.offset + bin.count++] = e.id
  }
}

const emptyBins = () =>
  Array.from({ length: PAGED_SHADOW_PER_PAGE_BIN_COUNT }, () => ({ offset: 0, count: 0 }))

/** A frame's per-page entries and their bins, filled again frame after frame
 *  (`pagedShadowCachePerPageBins`). */
export interface PagedShadowPerPageFrame {
  entries: PagedShadowPerPageEntry[]
  bins: PagedShadowPerPageBins
}
export const pagedShadowPerPageFrame = (): PagedShadowPerPageFrame => ({
  entries: [],
  bins: { ids: new Uint32Array(0), all: emptyBins(), directionalOnly: emptyBins() },
})

/**
 * Builds and initialises both dispatchers over every map `cache` gives
 * projection data this frame, into `frame`: its entries rewritten in place, its
 * ids made again only when their number changed. Returns its bins.
 */
export function pagedShadowCachePerPageBins(
  cache: PagedShadowCacheManager,
  frame: PagedShadowPerPageFrame,
) {
  const { entries, bins } = frame
  let count = 0,
    directional = 0
  const listed = cache.entryList
  for (let e = 0; e < listed.length; e++) {
    const entry = listed[e]
    if (entry.mapId < 0) continue
    const maps = entry.mapCaches
    for (let index = 0; index < maps.length; index++, count++) {
      const data = maps[index].projectionData,
        to = (entries[count] ??= { id: 0, finestMip: 0, directional: false })
      to.id = entry.mapId + index
      to.finestMip = data.finestMip
      to.directional = data.lightKind === LIGHT_KIND.directional
      if (to.directional) directional++
    }
  }
  if (bins.ids.length !== count + directional) bins.ids = new Uint32Array(count + directional)
  countingSort(entries, count, false, 0, bins.all, bins.ids)
  countingSort(entries, count, true, count, bins.directionalOnly, bins.ids)
  return bins
}

/** The thread-per-id bin's groups of 8 × 8, in rows past one dimension's (`dispatchRows`): its
 *  kernel ranks its threads of every row with `flatIndex` (`pagedShadowMapWalkOf`). */
const threadPerIdGroups = (bin: PagedShadowPerPageBin) =>
  ceilDiv(bin.count, PAGED_SHADOW_PER_PAGE_GROUP_XY ** 2)

/** Words of one bin's slot, the `PagedShadowMapWalkParams` a per-page dispatch binds. */
export const PAGED_SHADOW_PER_PAGE_BIN_WORDS = 4

/** Bin `b`'s `PagedShadowMapWalkParams` words — offset, count, page-walk step (0 for the thread-per-id bin), thread per id —
 *  at `out[at]`. */
function pagedShadowWritePerPageBinArgs(
  out: Uint32Array,
  at: number,
  bin: PagedShadowPerPageBin,
  b: number,
) {
  const dim = PAGED_SHADOW_PER_PAGE_BIN_GRID[b]
  out[at] = bin.offset
  out[at + 1] = bin.count
  out[at + 2] = dim * PAGED_SHADOW_PER_PAGE_GROUP_XY
  out[at + 3] = dim === 0 ? 1 : 0
}

/** The slot of bin `b` of the `all` set, or of the directional-only one: the sets follow one another, `PAGED_SHADOW_PER_PAGE_BIN_COUNT` slots each. */
export const perPageSlot = (directionalOnly: boolean, b: number) =>
  (directionalOnly ? PAGED_SHADOW_PER_PAGE_BIN_COUNT : 0) + b

/** The per-page slots of `args` (laid as the buffer, `slots` apart) written for the bin sets `sets`, the `all`
 *  bins first and the directional-only ones after them: a bin a frame does not have holds zeros, the padding
 *  past a slot's words is never touched. The marking and the page management each write their own. */
export function pagedShadowWritePerPageSlots(
  args: Uint32Array,
  slots: UniformSlots,
  sets: readonly (readonly PagedShadowPerPageBin[])[],
) {
  for (let s = 0; s * PAGED_SHADOW_PER_PAGE_BIN_COUNT < slots.count; s++) {
    const set = sets[s] ?? []
    for (let b = 0; b < PAGED_SHADOW_PER_PAGE_BIN_COUNT; b++) {
      const at = perPageSlot(s === 1, b) * slots.strideWords
      if (b < set.length) pagedShadowWritePerPageBinArgs(args, at, set[b], b)
      else args.fill(0, at, at + slots.words)
    }
  }
}

/** Bin `b`'s dispatch: `dim`² groups per id, or one thread per id for the last bin. The ids of
 *  a grouped bin run along z in rows past one dimension's (`dispatchGrid`), each row `dim` groups
 *  up y: its kernel ranks a map by its row and z (`pagedShadowMapWalkOf`). */
export function pagedShadowDispatchPerPageBin(
  pass: GPUComputePassEncoder,
  bin: PagedShadowPerPageBin,
  b: number,
) {
  const dim = PAGED_SHADOW_PER_PAGE_BIN_GRID[b]
  if (dim === 0) dispatchRows(pass, threadPerIdGroups(bin))
  else {
    const [z, rows] = dispatchGrid(bin.count)
    pass.dispatchWorkgroups(dim, dim * rows, z)
  }
}

// ---- Map view looking down +z ----------------------------------------------------------------

/**
 * The view-to-clip of a view looking down +z (w = its depth) from the engine's projection of a
 * right-handed view looking down −z (WebGPU depth range): P · diag(1, 1, −1, 1), its third column
 * negated, column-major as the engine's.
 */
export function pagedShadowForwardZViewToClip(
  projection: ArrayLike<number>,
  out = new Float32Array(16),
) {
  return negateColumnMatrix4(out, projection, 2)
}

// ---- Pass inputs -------------------------------------------------------------------------------

/** What the per-pixel marking reads of the engine's frame (the shadow demand pass's inputs). */
export interface PagedShadowMarkingView {
  depth: GPUTextureView
  normalRough: GPUTextureView
  flags: GPUTextureView
  /** The deferred pass's `View` uniform (VIEW_WGSL). */
  view: GPUBuffer
  directLights: GPUBuffer
  tileLights: GPUBuffer
  /** The shadowed lights' grid the pruning of `tileLights` writes and the passes walk in its place, as
   *  long as the light grid's view part (`pagedShadowLightGridFor`), over `gridCells` cells (columns × depth
   *  slices). */
  lightGrid: GPUBuffer
  gridCells: number
  /** i32 per `directLights.items` entry: its paged shadow map id (first face for a point light), −1 for none. */
  lightPagedShadowIds: GPUBuffer
  /** The u32 ids of this view's directional (clipmap) maps. */
  sunMapIds: GPUBuffer
  sunMapCount: number
  viewRectMin: [number, number]
  viewSize: [number, number]
  /** The +z-forward view-to-clip (`pagedShadowForwardZViewToClip`). */
  viewToClip: ArrayLike<number>
  /** The matrix from the view's space to the shifted one (`froxel/froxelView.ts`), the froxel marking's. */
  viewToShifted: ArrayLike<number>
  /** The map view's origin shift (−camera position), double precision, split high/low. */
  originShift: [number, number, number]
  /** Whether the suns' shadow on the water is the projection's (`thinWaterPagedShadowFiltering`), a trace at the pushed point. */
  waterSunProjected?: boolean
  /** The hair strands of the view, where it holds valid ones: their pages are marked after the
   *  surfaces', from either the pixels or the froxels (`pagedShadowPixelPageMarkingWgsl` input `strands`). */
  hair?: HairShadowSource
  /** The sampled lighting's samples, where it lights the view with the maps' pages marked from them alone (`sampledLightsPagedShadowMarkPages`): the pixel pass then
   *  leaves the local lights out and the sample pass marks their pages (`pagedShadowSampleMarkingWgsl.ts`). */
  samples?: PagedShadowMarkingSamples
  /** The same for the nearest translucent layer's samples, which stand on the layer's depth (`sampledLightsFrontLayer`): its lights' pages are marked too. */
  frontSamples?: PagedShadowMarkingFrontSamples
}

/** The samples the marking marks the local lights' pages from. */
export interface PagedShadowMarkingSamples {
  /** The samples' texture (`r32uint`), and the sampled lighting's uniform. */
  texture: GPUTextureView
  params: GPUBuffer
  /** The groups across and down: the samples' size over the group's side. */
  workgroups: readonly [number, number]
}

/** The samples of the nearest translucent layer, and the depth of the layer they stand on. */
export interface PagedShadowMarkingFrontSamples extends PagedShadowMarkingSamples {
  depth: GPUTextureView
}

export interface PagedShadowMarkingFrame {
  /** The frame's slots: ids [0, mapCount). */
  mapCount: number
  /** The maps claimed (`PagedShadowMapIds.claimedCount`), the first `singleMaps` of them at the ids [0, singleMaps), the others from the id
   *  `PAGED_SHADOW_MAX_SINGLE_PAGE_MAPS`: the marking's kernels that walk the maps walk these. */
  claimed: number
  singleMaps: number
  perPage: PagedShadowPerPageBins
  /** The camera's kind as the engine knows it, never a matrix test (`projection/projectionPass.ts`). */
  perspective: boolean
  /** Absent: no pixel marking (pixel page marking off). */
  view?: PagedShadowMarkingView
  /** The view's shadow settings the marking reads (the page dilation, the pixel stride, the
   *  backface cull); absent, every default. */
  settings?: ShadowValues
  /** The pages of the classic shadow maps (`shadowVirtualEnable` off) to ask for, `count` entries of `PAGED_SHADOW_DENSE_ENTRY_WORDS` words in `words`
   *  (`denseEntries.ts`); absent, none. */
  dense?: {
    readonly words: Uint32Array<ArrayBuffer>
    readonly count: number
    /** The atlas buffer's words a map has (`planAtlasIn`), written to the buffer each frame. */
    readonly atlas: AtlasPlan
  }
  /** Whether the compute throttle runs this frame: the programs that read each map's own bias. */
  throttled?: boolean
  /** Whether the pages the blended surfaces and the water asked last are asked again, their marks not drawn (`layerMarks/layerMarksPass.ts`). */
  holdsLayers?: boolean
  /** Encoded into the pass between the page rects' initialisation and the clear of the page tables: the compute throttle. */
  afterRects?: (pass: GPUComputePassEncoder) => void
}

// ---- Pipelines (cached per device) ------------------------------------------------------------

// ---- Pipes -------------------------------------------------------------------------------------

/** The labels of the marking's kernels, their pipes' and groups' alike. */
const RECT_LABEL = 'pagedShadow.initPageRects',
  RASTER_MARKS_LABEL = 'pagedShadow.clearRasterMarks',
  COARSE_LABEL = 'pagedShadow.markCoarse',
  DENSE_LABEL = 'pagedShadow.markDense',
  PRUNE_LABEL = 'pagedShadow.pruneLightGrid',
  PIXELS_LABEL = 'pagedShadow.markPagesFromPixels',
  HELD_PAGES_LABEL = 'pagedShadow.holdLayerPages'
/** The pixel pass's programs, by the pixels they mark: the surfaces', or the hair strands' (input `strands`). */
type PixelsVariant = 'pixels' | 'pixelsStrands'
const pixelsVariant = (input: PagedShadowInputType): PixelsVariant =>
  input === 'strands' ? 'pixelsStrands' : 'pixels'
/** The label of that program's pipe and groups; made where a pipe or group is, not each frame. */
const pixelsLabel = (input: PagedShadowInputType, throttled = false) =>
  PIXELS_LABEL + pixelsVariant(input).slice('pixels'.length) + (throttled ? 'Throttled' : '')

/** The bind group layouts of the marking's kernels, the entries of the group past the tables'. */
const clearGroups = (tables: GPUBindGroupLayoutEntry[], written: readonly unknown[]) => [
  [
    ...tables,
    computeUniformEntry(3, { hasDynamicOffset: true }),
    ...written.map((_, n) => computeBufferEntry(4 + n, 'storage')),
  ],
]
const froxelBuildGroups = () => [
  [computeTextureEntry(0, 'depth'), computeUniformEntry(1), computeBufferEntry(2, 'storage')],
]
const froxelArgsGroups = () => [
  [computeUniformEntry(0), computeBufferEntry(1, 'storage'), computeBufferEntry(2, 'storage')],
]
/** The layout entries every pass that marks a position shares past its own (`PAGED_SHADOW_MARKING_BINDING`), seen by `stage`. */
export const markingLightsLayout = (stage: GPUShaderStageFlags = COMPUTE) => {
  const at = PAGED_SHADOW_MARKING_BINDING
  return [
    computeUniformEntry(at.view, {}, stage),
    computeBufferEntry(at.directLights, 'read-only-storage', stage),
    computeBufferEntry(at.tileLights, 'read-only-storage', stage),
    computeBufferEntry(at.lightIds, 'read-only-storage', stage),
    computeUniformEntry(at.sunIds, {}, stage),
    computeUniformEntry(at.params, {}, stage),
  ]
}
const froxelMarkGroups = (tables: GPUBindGroupLayoutEntry[]) => [
  tables,
  [computeUniformEntry(0), computeBufferEntry(1, 'read-only-storage'), ...markingLightsLayout()],
]
const pixelsGroups = (tables: GPUBindGroupLayoutEntry[], input: PagedShadowInputType) => [
  tables,
  [
    ...(input === 'strands'
      ? [
          computeTextureEntry(PAGED_SHADOW_STRANDS_MARKING_BINDING.hairDepth, 'unfilterable-float'),
          // A uniform: with the tables and the lights, the pass holds the eight storage buffers a stage
          // is given at least.
          computeUniformEntry(PAGED_SHADOW_STRANDS_MARKING_BINDING.counts),
          computeBufferEntry(PAGED_SHADOW_STRANDS_MARKING_BINDING.tiles, 'read-only-storage'),
        ]
      : [
          computeTextureEntry(0, 'depth'),
          computeTextureEntry(1, 'unfilterable-float'),
          computeTextureEntry(2, 'uint'),
        ]),
    ...markingLightsLayout(),
  ],
]

/** The pipes the marking has made so far, by name. */
type HeldPipes = Partial<
  Record<
    | PagedShadowClearStep
    | 'prune'
    | 'rasterMarks'
    | 'rect'
    | 'coarse'
    | 'dense'
    | 'heldPages'
    | `${PixelsVariant}${'' | 'Throttled'}${'' | 'NoLocals'}`
    | 'samples'
    | 'samplesThrottled'
    | 'froxelBuild'
    | 'froxelArgs'
    | 'froxelMark'
    | 'froxelMarkThrottled',
    PagedShadowComputePipe
  >
>

/** The froxels' build, the arguments of the marking over them and the marking itself (`froxel/`), where the view marks the pages from
 *  the froxels; each made when first asked, into `held`. */
const froxelMarkingPipes = (
  device: GPUDevice,
  layout: PagedShadowLayout,
  held: HeldPipes,
): FroxelPipes => ({
  froxelBuild: () =>
    (held.froxelBuild ??= pagedShadowComputePipe(
      device,
      FROXEL_BUILD_LABEL,
      FROXEL_BUILD_WGSL,
      FROXEL_BUILD_ENTRY,
      froxelBuildGroups(),
    )),
  froxelArgs: () =>
    (held.froxelArgs ??= pagedShadowComputePipe(
      device,
      FROXEL_ARGS_LABEL,
      FROXEL_ARGS_WGSL,
      FROXEL_ARGS_ENTRY,
      froxelArgsGroups(),
    )),
  froxelMark: (throttled = false) =>
    (held[throttled ? 'froxelMarkThrottled' : 'froxelMark'] ??= pagedShadowComputePipe(
      device,
      throttled ? `${FROXEL_MARK_LABEL}Throttled` : FROXEL_MARK_LABEL,
      pagedShadowFroxelPageMarkingWgsl(layout, throttled),
      FROXEL_MARK_ENTRY,
      froxelMarkGroups(pagedShadowBindGroupLayoutEntries(PAGED_SHADOW_PIXELS_SPECS, COMPUTE)),
    )),
})

type MarkingEntries = (
  specs: readonly PagedShadowBindingSpec[],
) => ReturnType<typeof pagedShadowBindGroupLayoutEntries>

/** The marking's small passes: the raster marks' clear, the light grid's pruning, the page rects, the coarse and the dense marking. */
function utilityPipes(
  device: GPUDevice,
  layout: PagedShadowLayout,
  held: HeldPipes,
  entries: MarkingEntries,
) {
  return {
    /** The raster marks' clear. */
    rasterMarks: () =>
      (held.rasterMarks ??= pagedShadowComputePipe(
        device,
        RASTER_MARKS_LABEL,
        pagedShadowClearRasterMarksWgsl(layout),
        'pagedShadowClearRasterMarks',
        [entries(PAGED_SHADOW_CLEAR_RASTER_MARKS_SPECS)],
      )),
    /** The pruning of the light grid into the shadowed lights' grid. */
    prune: () =>
      (held.prune ??= pagedShadowComputePipe(
        device,
        PRUNE_LABEL,
        pagedShadowPruneLightGridWgsl(),
        PAGED_SHADOW_PRUNE_LIGHT_GRID_ENTRY,
        [
          [
            computeUniformEntry(PAGED_SHADOW_PRUNE_BINDING.view),
            computeBufferEntry(PAGED_SHADOW_PRUNE_BINDING.directLights, 'read-only-storage'),
            computeBufferEntry(PAGED_SHADOW_PRUNE_BINDING.tileLights, 'read-only-storage'),
            computeBufferEntry(PAGED_SHADOW_PRUNE_BINDING.lightGrid, 'storage'),
          ],
        ],
      )),
  }
}

/** The marking's page rects, coarse and dense passes. */
function pagePipes(
  device: GPUDevice,
  layout: PagedShadowLayout,
  held: HeldPipes,
  entries: MarkingEntries,
) {
  return {
    rect: () =>
      (held.rect ??= pagedShadowComputePipe(
        device,
        RECT_LABEL,
        pagedShadowPageRectInitWgsl(layout),
        'pagedShadowInitPageRects',
        [[...entries(PAGED_SHADOW_INIT_RECT_SPECS), computeUniformEntry(4)]],
      )),
    coarse: () =>
      (held.coarse ??= pagedShadowComputePipe(
        device,
        COARSE_LABEL,
        pagedShadowCoarseMarkingWgsl(layout),
        'pagedShadowMarkCoarse',
        [[...entries(PAGED_SHADOW_COARSE_SPECS), computeUniformEntry(4)]],
      )),
    /** The hold of the pages the layers asked, made when a layer first marks. */
    heldPages: () =>
      (held.heldPages ??= pagedShadowComputePipe(
        device,
        HELD_PAGES_LABEL,
        pagedShadowHeldPagesWgsl(layout),
        HELD_PAGES_ENTRY,
        [entries(HELD_PAGES_SPECS)],
      )),
    /** The dense marking of the classic shadow maps, made when the first frame with `shadowVirtualEnable` off asks for it. */
    dense: () =>
      (held.dense ??= pagedShadowComputePipe(
        device,
        DENSE_LABEL,
        pagedShadowDenseMarkingWgsl(layout),
        'pagedShadowMarkDense',
        [
          [...entries(PAGED_SHADOW_COARSE_SPECS), computeUniformEntry(4)],
          [computeBufferEntry(0, 'read-only-storage'), computeBufferEntry(1, 'storage')],
        ],
      )),
  }
}

/** The pixel pass and the samples' marking. */
function pixelPipes(
  device: GPUDevice,
  layout: PagedShadowLayout,
  held: HeldPipes,
  entries: MarkingEntries,
) {
  return {
    /** The pixel pass; `throttled`, the `input` (`inputType.ts`) and `locals` pick its program. The compute throttle's are pipes of their
     *  own; their bind groups are the plain ones' (same bindings). */
    pixels: (throttled = false, input: PagedShadowInputType = 'gbuffer', locals = true) =>
      (held[`${pixelsVariant(input)}${throttled ? 'Throttled' : ''}${locals ? '' : 'NoLocals'}`] ??=
        pagedShadowComputePipe(
          device,
          pixelsLabel(input, throttled) + (locals ? '' : 'NoLocals'),
          pagedShadowPixelPageMarkingWgsl(layout, throttled, input, locals),
          'pagedShadowMarkPagesFromPixels',
          pixelsGroups(entries(PAGED_SHADOW_PIXELS_SPECS), input),
        )),
    /** The marks of the local lights' pages from the sampled lighting's samples. */
    samples: (throttled = false) =>
      (held[throttled ? 'samplesThrottled' : 'samples'] ??= pagedShadowComputePipe(
        device,
        'pagedShadow.markSamples',
        pagedShadowSampleMarkingWgsl(layout, throttled),
        PAGED_SHADOW_SAMPLE_MARKING_ENTRY,
        [
          entries(PAGED_SHADOW_PIXELS_SPECS),
          [
            computeTextureEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.depth, 'depth'),
            computeUniformEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.view),
            computeBufferEntry(
              PAGED_SHADOW_SAMPLE_MARKING_BINDING.directLights,
              'read-only-storage',
            ),
            computeBufferEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.lightIds, 'read-only-storage'),
            computeUniformEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.sunIds),
            computeUniformEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.marking),
            computeUniformEntry(SAMPLED_BINDINGS.params),
            computeTextureEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.samples, 'uint'),
          ],
        ],
      )),
  }
}

/** The marking's pipes for `layout` (`pagedShadowComputePipe`: made once a device and source), each made
 *  when first asked and kept: its WGSL is built and hashed the first time only. */
export function pagedShadowMarkingPipes(device: GPUDevice, layout: PagedShadowLayout) {
  const entries = (specs: readonly PagedShadowBindingSpec[]) =>
    pagedShadowBindGroupLayoutEntries(specs, COMPUTE)
  const clears = pagedShadowMarkingClears(layout)
  const held: HeldPipes = {}
  const clear = (step: PagedShadowClearStep) =>
    (held[step] ??= pagedShadowComputePipe(
      device,
      `pagedShadow.resetPageTable(${step})`,
      pagedShadowResetPageTableWgsl(clears[step].targets, layout),
      'pagedShadowClearPageTables',
      clearGroups(entries(PAGED_SHADOW_CLEAR_SPECS), clears[step].targets),
    ))
  return {
    /** The tables each clear clears and the maps it walks (`pagedShadowMarkingClears`). */
    clears,
    /** The clear `step`; none when it clears no table. */
    clear: (step: PagedShadowClearStep) => (clears[step].targets.length ? clear(step) : undefined),
    ...utilityPipes(device, layout, held, entries),
    ...pagePipes(device, layout, held, entries),
    ...froxelMarkingPipes(device, layout, held),
    ...pixelPipes(device, layout, held, entries),
  }
}

// ---- Marking object ----------------------------------------------------------------------------

export interface PagedShadowMarking {
  /** Records the marking's dispatches into `pass` (uniform/id uploads go through the queue). */
  encode(pass: GPUComputePassEncoder, frame: PagedShadowMarkingFrame): void
  /** The marking's parameters, those of the frame encoded last: what the blended surfaces' marks read (`layerMarks/layerMarksPass.ts`). */
  readonly params: GPUBuffer
  /** The target of the blended layers' marks, of `size` cells at least: the largest asked is kept, so that a view and a capture that
   *  alternate make none again — nothing is read of it, and each draws within its own viewport. None past the device's texture edge. */
  layerCells(size: readonly [number, number]): GPUTextureView | undefined
  /** Whether the layers' pages can be held (`PagedShadowMarkingFrame.holdsLayers`): its program, asked here, has landed. */
  holdsPages(): boolean
  /** The atlas buffer of the classic shadow maps' tiles (`ATLAS_MAP_WORDS` a map), written by the dense marking; none while the maps are virtual or the marking did not run this frame (its pipeline compiling). */
  atlasBuffer(): GPUBuffer | undefined
  destroy(): void
}

/** A pixel stride of the marking, held to [1, 128] as the setting's own range. */
export const markStride = (stride: number) => clamp(stride, 1, 128)

/** The target the blended layers' marks are drawn over, a texel a cell of the marking's stride (`layerMarks/layerMarksPass.ts`). */
export const LAYER_CELLS_FORMAT: GPUTextureFormat = 'r8unorm'
const layerCellsSpec = () => ({
  label: 'pagedShadow.marking.layerCells',
  format: LAYER_CELLS_FORMAT,
  usage: GPUTextureUsage.RENDER_ATTACHMENT,
})
/** The marking's groups over the tables of a frame set (`pagedShadowPerFrameSet`), made as asked. */
interface TableGroups {
  clear: Partial<Record<PagedShadowClearStep, GPUBindGroup>>
  rasterMarks?: GPUBindGroup
  rect?: GPUBindGroup
  coarse?: GPUBindGroup
  dense?: GPUBindGroup
  heldPages?: GPUBindGroup
  pixels: Partial<Record<PixelsVariant, GPUBindGroup>>
  samples?: GPUBindGroup
  froxelMark?: GPUBindGroup
}
const newTableGroups = (): TableGroups => ({ clear: {}, pixels: {} })

/** @internal The marking's parameters of `frame`, laid as the uniform: `f` and `u` are the two views of its
 *  words. */
export function fillMarkingParams(
  f: Float32Array,
  u: Uint32Array,
  frame: Pick<
    PagedShadowMarkingFrame,
    'view' | 'settings' | 'perspective' | 'claimed' | 'singleMaps'
  >,
) {
  f.fill(0)
  const v = frame.view
  const s = frame.settings ?? PAGED_SHADOW_DEFAULT_SHADOWS
  f[40] = s.shadowPageDilationBorderSizeDirectional
  f[41] = s.shadowPageDilationBorderSizeLocal
  u[42] = markStride(s.shadowPageMarkingPixelStrideX)
  u[43] = markStride(s.shadowPageMarkingPixelStrideY)
  u[44] = s.shadowCullBackfacingPixels ? 1 : 0
  f[45] = s.shadowFirstPersonPixelRequestBias
  u[46] = s.shadowFirstPersonRequestMinLevelClamp
  if (v) {
    copyMatrix4(f, v.viewToClip)
    pagedShadowWriteDepthFromDeviceZ(f, 16, f, frame.perspective)
    for (let k = 0; k < 3; k++) writeSplitDouble(f, 20 + k, 24 + k, v.originShift[k])
    u[28] = v.viewRectMin[0]
    u[29] = v.viewRectMin[1]
    u[30] = v.viewSize[0]
    u[31] = v.viewSize[1]
    u[23] = v.sunMapCount
    // The eye and the forward axis in the shifted space: the view's origin and its +z.
    for (let k = 0; k < 3; k++) {
      f[32 + k] = v.viewToShifted[12 + k]
      f[36 + k] = v.viewToShifted[8 + k]
    }
    u[35] = frame.perspective ? 0 : 1
    u[39] = v.waterSunProjected ? 1 : 0
  }
  // The number of page rects to clear, and where the claimed maps lie.
  u[27] = frame.claimed * PAGED_SHADOW_MIPS
  u[47] = frame.singleMaps
}

/** One dispatch of `p` in `pass`: its tables' group `g0`, the view's `g1` when it has one,
 *  `groups` workgroups, split in rows past one dimension's (`dispatchRows`). */
function dispatch(
  pass: GPUComputePassEncoder,
  p: PagedShadowComputePipe,
  g0: GPUBindGroup,
  g1: GPUBindGroup | undefined,
  groups: number,
) {
  if (!p.pipeline) return
  pass.setPipeline(p.pipeline)
  pass.setBindGroup(0, g0)
  if (g1) pass.setBindGroup(1, g1)
  dispatchRows(pass, groups)
}

/** The entries of `PAGED_SHADOW_MARKING_BINDING` over the view `of` answers and the marking's `params`. */
export const markingLightEntries = (
  of: () => PagedShadowMarkingView | undefined,
  params: () => GPUBuffer | undefined,
) => {
  const at = PAGED_SHADOW_MARKING_BINDING
  return [
    bufferEntry(at.view, () => of()?.view),
    bufferEntry(at.directLights, () => of()?.directLights),
    // The light grid pruned (`pagedShadowPruneLightGrid`): the walk reads it as the engine's, `tileLights`.
    bufferEntry(at.tileLights, () => of()?.lightGrid),
    bufferEntry(at.lightIds, () => of()?.lightPagedShadowIds),
    bufferEntry(at.sunIds, () => of()?.sunMapIds),
    bufferEntry(at.params, params),
  ]
}

/** The pixel pass's view group (group 1): its entries read the frame's `view` (its strands for the
 *  input `strands`), the group made again when a resource they name moved (`entriesMoved`). A view
 *  marking both inputs holds one of these for each. */
function createPixelsView(device: GPUDevice, params: GPUBuffer) {
  let view: PagedShadowMarkingView | undefined, viewGroup: GPUBindGroup | undefined
  const viewBound = createWebgpuBindIdentity()
  const lightEntries = markingLightEntries(
    () => view,
    () => params,
  )
  const entriesOf = {
    pixels: [
      resourceEntry(0, () => view?.depth),
      resourceEntry(1, () => view?.normalRough),
      resourceEntry(2, () => view?.flags),
      ...lightEntries,
    ],
    pixelsStrands: [
      resourceEntry(PAGED_SHADOW_STRANDS_MARKING_BINDING.hairDepth, () => view?.hair?.hairDepth),
      ...lightEntries,
      bufferEntry(PAGED_SHADOW_STRANDS_MARKING_BINDING.counts, () => view?.hair?.counts),
      bufferEntry(PAGED_SHADOW_STRANDS_MARKING_BINDING.tiles, () => view?.hair?.tiles),
    ],
  } satisfies Record<PixelsVariant, GPUBindGroupEntry[]>
  return {
    /** The pixel pass's group 1 over `v` for `input`: its surfaces, or its strands. */
    group(
      p: PagedShadowComputePipe,
      v: PagedShadowMarkingView,
      input: PagedShadowInputType = 'gbuffer',
    ) {
      view = v
      const entries = (viewBound.entries[0] = entriesOf[pixelsVariant(input)])
      if (viewBound.entriesMoved(p.groups[1])) viewGroup = undefined
      return (viewGroup ??= device.createBindGroup({
        label: pixelsLabel(input),
        layout: p.groups[1],
        entries,
      }))
    },
    /** Nothing of the last frame's view held. */
    release() {
      view = viewGroup = undefined
      viewBound.next.length = 0
      viewBound.moved()
    },
  }
}

/** The sample pass's view group (group 1): the depth, the view, the lights and their maps' ids, the marking's parameters and the samples, made again
 *  when a resource they name moved. */
function createSamplesView(device: GPUDevice, params: GPUBuffer, front = false) {
  let view: PagedShadowMarkingView | undefined, viewGroup: GPUBindGroup | undefined
  const viewBound = createWebgpuBindIdentity()
  const entries = [
    resourceEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.depth, () =>
      front ? view?.frontSamples?.depth : view?.depth,
    ),
    bufferEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.view, () => view?.view),
    bufferEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.directLights, () => view?.directLights),
    bufferEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.lightIds, () => view?.lightPagedShadowIds),
    bufferEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.sunIds, () => view?.sunMapIds),
    bufferEntry(PAGED_SHADOW_SAMPLE_MARKING_BINDING.marking, () => params),
    bufferEntry(
      SAMPLED_BINDINGS.params,
      () => (front ? view?.frontSamples : view?.samples)?.params,
    ),
    resourceEntry(
      PAGED_SHADOW_SAMPLE_MARKING_BINDING.samples,
      () => (front ? view?.frontSamples : view?.samples)?.texture,
    ),
  ]
  return {
    group(p: PagedShadowComputePipe, v: PagedShadowMarkingView) {
      view = v
      viewBound.entries[0] = entries
      if (viewBound.entriesMoved(p.groups[1])) viewGroup = undefined
      return (viewGroup ??= device.createBindGroup({
        label: 'pagedShadow.markSamples',
        layout: p.groups[1],
        entries,
      }))
    },
    release() {
      view = viewGroup = undefined
      viewBound.next.length = 0
      viewBound.moved()
    },
  }
}

/** The pruning's group over the frame's view, lights, light grid and shadowed lights' grid, made again
 *  when one of them moved. */
function createPrune(device: GPUDevice) {
  let key: readonly unknown[] = [],
    group: GPUBindGroup | undefined
  return {
    /** The pruning of `v`'s light grid into its shadowed lights' grid: a thread a cell. */
    encode(pass: GPUComputePassEncoder, p: PagedShadowComputePipe, v: PagedShadowMarkingView) {
      const next = [p.groups[0], v.view, v.directLights, v.tileLights, v.lightGrid]
      if (!group || next.some((resource, k) => resource !== key[k])) {
        key = next
        group = device.createBindGroup({
          label: PRUNE_LABEL,
          layout: p.groups[0],
          entries: [
            { binding: PAGED_SHADOW_PRUNE_BINDING.view, resource: { buffer: v.view } },
            {
              binding: PAGED_SHADOW_PRUNE_BINDING.directLights,
              resource: { buffer: v.directLights },
            },
            { binding: PAGED_SHADOW_PRUNE_BINDING.tileLights, resource: { buffer: v.tileLights } },
            { binding: PAGED_SHADOW_PRUNE_BINDING.lightGrid, resource: { buffer: v.lightGrid } },
          ],
        })
      }
      if (!p.pipeline) return
      pass.setPipeline(p.pipeline)
      pass.setBindGroup(0, group)
      pass.dispatchWorkgroups(ceilDiv(v.gridCells, PAGED_SHADOW_LIGHT_GRID_GROUP))
    },
    /** Nothing of the last frame's buffers held. */
    release() {
      key = []
      group = undefined
    },
  }
}

/** What the page-table clears hold: the per-page args buffer `perPage` (`slots` apart, `perPageData`
 *  laid as it), the ids in `res.perPageIds`, the pipes and the frame set's groups. */
interface PageClears {
  device: GPUDevice
  res: PagedShadowResources
  pipes: ReturnType<typeof pagedShadowMarkingPipes>
  perPage: GPUBuffer
  slots: ReturnType<typeof uniformSlots>
  perPageData: Uint32Array<ArrayBuffer>
  tableGroups: () => TableGroups
}

/** Per-bin args, written for both dispatchers. */
function writePerPage(
  { device, res, perPage, slots, perPageData }: PageClears,
  bins: PagedShadowPerPageBins,
) {
  if (bins.ids.length > res.layout.mapSlots)
    throw new Error('paged shadow map: per-page ids exceed res.perPageIds')
  // The ids only when they changed: a new set's buffer starts zeroed (`writeChanged`).
  writeChanged(device, res.perPageIds, bins.ids, 0, bins.ids.length)
  // Every slot's words are written again: nothing is cleared first.
  pagedShadowWritePerPageSlots(perPageData, slots, [bins.all, bins.directionalOnly])
  writeChangedSlots(device, perPage, perPageData, slots)
}

/** The clear `step` over the maps it walks (`pagedShadowMarkingClears`): one dispatch per non-empty bin. */
function resetPageTables(
  { device, res, pipes, perPage, slots, tableGroups }: PageClears,
  pass: GPUComputePassEncoder,
  step: PagedShadowClearStep,
  bins: PagedShadowPerPageBins,
) {
  const p = pipes.clear(step)
  if (!p) return
  const { walk, targets } = pipes.clears[step]
  const groups = tableGroups()
  const group = (groups.clear[step] ??= device.createBindGroup({
    label: `pagedShadow.resetPageTable(${step})`,
    layout: p.groups[0],
    entries: [
      ...pagedShadowBindGroupEntries(res, PAGED_SHADOW_CLEAR_SPECS),
      ...sequentialEntries(
        [
          { buffer: perPage, size: 16 },
          ...targets.map((target) => ({ buffer: res.current[target] })),
        ],
        3,
      ),
    ],
  }))
  const list = bins[walk]
  if (!p.pipeline) return
  pass.setPipeline(p.pipeline)
  for (let b = 0; b < list.length; b++) {
    const bin = list[b]
    if (bin.count <= 0) continue
    pass.setBindGroup(0, group, slots.offset(perPageSlot(walk === 'directionalOnly', b)))
    pagedShadowDispatchPerPageBin(pass, bin, b)
  }
}

/** What the marking holds past its buffers: the kernels' pipes, their groups and the parts that
 *  mark. */
interface MarkingState {
  layerCells?: SizedTexture | undefined
  device: GPUDevice
  res: PagedShadowResources
  params: GPUBuffer
  /** Group 0 of a pipe over the tables a kernel names (`tablesGroup`). */
  group: TablesGroup
  paramF32: Float32Array<ArrayBuffer>
  paramU32: Uint32Array<ArrayBuffer>
  pipes: ReturnType<typeof pagedShadowMarkingPipes>
  clears: PageClears
  pixelsView: ReturnType<typeof createPixelsView>
  /** The strands' pass's view group, its own: a view marks both inputs. */
  strandsView: ReturnType<typeof createPixelsView>
  /** The sample pass's view group, and the nearest translucent layer's. */
  samplesView: ReturnType<typeof createSamplesView>
  frontSamplesView: ReturnType<typeof createSamplesView>
  prune: ReturnType<typeof createPrune>
  froxels: FroxelMarking
  /** What the froxel passes take of the frame beside its view, rewritten by each frame. */
  froxelContext: FroxelMarkContext
  /** The classic shadow maps' entries buffer and its group, made when the first frame that has them asks. */
  dense: { buffer?: GPUBuffer; group?: GPUBindGroup; rects?: GPUBuffer; marked?: boolean }
}

/** Group 0 of `p` over the tables `specs` name and the parameters at `paramsBinding`. */
const tablesGroup =
  (device: GPUDevice, res: PagedShadowResources, params: GPUBuffer): TablesGroup =>
  (label, p, specs, paramsBinding) =>
    pagedShadowSpecGroup(
      device,
      p.groups[0],
      res,
      specs,
      label,
      paramsBinding === undefined ? [] : [{ binding: paramsBinding, resource: { buffer: params } }],
    )

/** What the marking marks past the coarse pages: nothing where `shadowMarkPixelPages` is off (the
 *  pages of the view are not asked), else the pages from the pixels or, with
 *  `shadowMarkPagesUseFroxels`, from the froxels. */
export const viewMarking = (shadows: ShadowValues) =>
  !shadows.shadowVirtualEnable
    ? 'dense'
    : !shadows.shadowMarkPixelPages
      ? 'none'
      : shadows.shadowMarkPagesUseFroxels
        ? 'froxels'
        : 'pixels'

/** What a marking marks past the coarse pages (`viewMarking`). */
export type PagedShadowViewMarking = ReturnType<typeof viewMarking>

/** The marks from the pixels of the view `v`, one group a tile. */
function markFromPixels(
  state: MarkingState,
  pass: GPUComputePassEncoder,
  v: PagedShadowMarkingView,
  s: ShadowValues,
  groups: TableGroups,
  throttled: boolean,
) {
  const stridedX = ceilDiv(v.viewSize[0], markStride(s.shadowPageMarkingPixelStrideX)),
    stridedY = ceilDiv(v.viewSize[1], markStride(s.shadowPageMarkingPixelStrideY))
  // With the samples marking the local lights' pages, the pixel pass leaves those out.
  const locals = !v.samples
  const pixels = state.pipes.pixels(throttled, 'gbuffer', locals)
  groups.pixels.pixels ??= state.group(pixelsLabel('gbuffer'), pixels, PAGED_SHADOW_PIXELS_SPECS)
  dispatch(
    pass,
    pixels,
    groups.pixels.pixels,
    state.pixelsView.group(pixels, v),
    // A group a tile, in rows: the kernel reads its tile back (`pagedShadowMarkPagesFromPixels`).
    ceilDiv(stridedX, PAGED_SHADOW_MARK_PIXELS_GROUP_XY) *
      ceilDiv(stridedY, PAGED_SHADOW_MARK_PIXELS_GROUP_XY),
  )
  if (v.samples) markFromSamples(state, pass, v, groups, throttled, v.samples, state.samplesView)
  if (v.frontSamples)
    markFromSamples(state, pass, v, groups, throttled, v.frontSamples, state.frontSamplesView)
}

/** The marks of the local lights' pages from the sampled lighting's samples `from` (the surfaces', or the nearest translucent layer's), a thread a sample, over the group `view`. */
function markFromSamples(
  state: MarkingState,
  pass: GPUComputePassEncoder,
  v: PagedShadowMarkingView,
  groups: TableGroups,
  throttled: boolean,
  from: PagedShadowMarkingSamples,
  view: ReturnType<typeof createSamplesView>,
) {
  const samples = state.pipes.samples(throttled)
  if (!samples.pipeline) return
  groups.samples ??= state.group('pagedShadow.markSamples', samples, PAGED_SHADOW_PIXELS_SPECS)
  pass.setPipeline(samples.pipeline)
  pass.setBindGroup(0, groups.samples)
  pass.setBindGroup(1, view.group(samples, v))
  pass.dispatchWorkgroups(from.workgroups[0], from.workgroups[1])
}

/** The marks from the hair strands `hair` of the view `v`, after the surfaces': one group a tile of the
 *  list of all the tiles with strands, an indirect dispatch over it. */
function markFromStrands(
  state: MarkingState,
  pass: GPUComputePassEncoder,
  v: PagedShadowMarkingView,
  hair: HairShadowSource,
  groups: TableGroups,
  throttled: boolean,
) {
  const strands = state.pipes.pixels(throttled, 'strands')
  if (!strands.pipeline) return
  groups.pixels.pixelsStrands ??= state.group(
    pixelsLabel('strands'),
    strands,
    PAGED_SHADOW_PIXELS_SPECS,
  )
  pass.setPipeline(strands.pipeline)
  pass.setBindGroup(0, groups.pixels.pixelsStrands)
  pass.setBindGroup(1, state.strandsView.group(strands, v, 'strands'))
  pass.dispatchWorkgroupsIndirect(hair.dispatchArgs, HAIR_ALL_TILES_DISPATCH)
}

/** The pages of the classic shadow maps `frame.dense` names, asked for as the coarse pages are: a row of groups an entry. */
function markDense(
  state: MarkingState,
  pass: GPUComputePassEncoder,
  groups: TableGroups,
  frame: PagedShadowMarkingFrame,
) {
  const entries = frame.dense
  if (!entries || entries.count === 0) return
  const { device } = state
  const held = state.dense
  held.buffer ??= device.createBuffer({
    label: DENSE_LABEL,
    size: DENSE_MAX_ENTRIES * PAGED_SHADOW_DENSE_ENTRY_WORDS * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  // The atlas buffer (`pagedShadowAtlasRects`): the page rects zero before the frame's entries ask, and the tiles the plan placed.
  const atlasWords = entries.atlas.words
  if (!held.rects || held.rects.size !== atlasWords.byteLength) {
    held.rects?.destroy()
    held.rects = device.createBuffer({
      label: DENSE_LABEL,
      size: atlasWords.byteLength,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
    held.group = undefined
  }
  // Written before the pipeline is asked: a frame without the marking still hands the raster this frame's tiles (no rect, so no tile drawn).
  device.queue.writeBuffer(held.rects, 0, atlasWords)
  const dense = state.pipes.dense()
  if (!dense.pipeline) return
  groups.dense ??= state.group(DENSE_LABEL, dense, PAGED_SHADOW_COARSE_SPECS, 4)
  held.group ??= device.createBindGroup({
    label: DENSE_LABEL,
    layout: dense.groups[1],
    entries: [
      { binding: 0, resource: { buffer: held.buffer } },
      { binding: 1, resource: { buffer: held.rects } },
    ],
  })
  device.queue.writeBuffer(
    held.buffer,
    0,
    entries.words,
    0,
    entries.count * PAGED_SHADOW_DENSE_ENTRY_WORDS,
  )
  pass.setPipeline(dense.pipeline)
  pass.setBindGroup(0, groups.dense)
  pass.setBindGroup(1, held.group)
  pass.dispatchWorkgroups(PAGED_SHADOW_DENSE_GROUPS_ACROSS, entries.count)
  held.marked = true
}

/** Frees what the dense marking holds: its entries and the atlas buffer; the next classic frame makes them again. */
function releaseDense(held: MarkingState['dense']) {
  held.buffer?.destroy()
  held.rects?.destroy()
  held.buffer = held.rects = held.group = undefined
}

/** The raster marks cleared, the page rects set to empty, the compute throttle where it runs, then the page table and its flags cleared. */
function clearMarks(
  state: MarkingState,
  pass: GPUComputePassEncoder,
  frame: PagedShadowMarkingFrame,
  groups: TableGroups,
) {
  const { pipes, clears } = state
  const rasterMarks = pipes.rasterMarks()
  groups.rasterMarks ??= state.group(
    RASTER_MARKS_LABEL,
    rasterMarks,
    PAGED_SHADOW_CLEAR_RASTER_MARKS_SPECS,
  )
  dispatch(
    pass,
    rasterMarks,
    groups.rasterMarks,
    undefined,
    ceilDiv(state.res.rasterMarks.size / 4, PAGED_SHADOW_GROUP_WIDTH),
  )
  const rect = pipes.rect()
  groups.rect ??= state.group(RECT_LABEL, rect, PAGED_SHADOW_INIT_RECT_SPECS, 4)
  dispatch(
    pass,
    rect,
    groups.rect,
    undefined,
    ceilDiv(frame.claimed * PAGED_SHADOW_MIPS, PAGED_SHADOW_GROUP_WIDTH),
  )
  frame.afterRects?.(pass)
  resetPageTables(clears, pass, 'tables', frame.perPage)
}

/** The marking's dispatches of `frame` into `pass`. */
function encodeMarking(
  state: MarkingState,
  pass: GPUComputePassEncoder,
  frame: PagedShadowMarkingFrame,
) {
  const { device, params, pipes, clears } = state
  const mapCount = frame.mapCount
  const s = frame.settings ?? PAGED_SHADOW_DEFAULT_SHADOWS
  const marking = viewMarking(s)
  // The froxels' buffers are held while the marking is from them, a
  // frame without a map included.
  if (marking !== 'froxels') state.froxels.destroy()
  state.dense.marked = false
  // The atlas buffer is held while the maps are classic.
  if (marking !== 'dense') releaseDense(state.dense)
  // No shadow map: nothing to mark.
  if (mapCount === 0) return
  fillMarkingParams(state.paramF32, state.paramU32, frame)
  writeChanged(device, params, state.paramU32, 0, state.paramU32.length)
  writePerPage(clears, frame.perPage)
  // The page requests and the receiver cover cleared, then the rest (`clearMarks`).
  resetPageTables(clears, pass, 'requests', frame.perPage)
  resetPageTables(clears, pass, 'receiver', frame.perPage)
  const groups = clears.tableGroups()
  clearMarks(state, pass, frame, groups)
  // The shadowed lights' grid: the marking and the projection both read it, whatever the projection holds.
  if (frame.view?.gridCells) state.prune.encode(pass, pipes.prune(), frame.view)
  // The coarse pages after the clears: pixel marks must be able to overwrite its plain stores.
  const coarse = pipes.coarse()
  groups.coarse ??= state.group(COARSE_LABEL, coarse, PAGED_SHADOW_COARSE_SPECS, 4)
  dispatch(pass, coarse, groups.coarse, undefined, ceilDiv(frame.claimed, PAGED_SHADOW_GROUP_WIDTH))
  // The classic shadow maps ask for every page they draw, from no pixel of the view.
  if (marking === 'dense') return markDense(state, pass, groups, frame)
  const v = frame.view
  if (!v || marking === 'none') return
  if (marking === 'pixels') markFromPixels(state, pass, v, s, groups, !!frame.throttled)
  else {
    const froxels = state.froxelContext
    froxels.perspective = frame.perspective
    froxels.throttled = !!frame.throttled
    froxels.groups = groups
    state.froxels.mark(pass, v, froxels)
  }
  // The strands' pages after the surfaces', whichever marked them.
  if (v.hair) markFromStrands(state, pass, v, v.hair, groups, !!frame.throttled)
  if (frame.holdsLayers) {
    const pages = pipes.heldPages()
    groups.heldPages ??= state.group(HELD_PAGES_LABEL, pages, HELD_PAGES_SPECS)
    const count = ceilDiv(state.res.layout.poolPages, PAGED_SHADOW_GROUP_WIDTH)
    dispatch(pass, pages, groups.heldPages, undefined, count)
  }
}

/** Destroys what the marking holds; nothing of the last frame's view stays held past it. */
function releaseMarking(state: MarkingState) {
  state.params.destroy()
  state.clears.perPage.destroy()
  state.froxels.destroy()
  releaseDense(state.dense)
  state.pixelsView.release()
  state.strandsView.release()
  state.samplesView.release()
  state.frontSamplesView.release()
  state.prune.release()
  state.layerCells = releaseSized(state.device, state.layerCells)
}

/** The target of the layers' marks, grown to `width` by `height` cells where it is smaller. */
function layerCellsOf(state: MarkingState, [width, height]: readonly [number, number]) {
  const [heldWidth, heldHeight] = state.layerCells?.size ?? [0, 0]
  const size = [Math.max(width, heldWidth), Math.max(height, heldHeight)] as const
  state.layerCells = sizedTexture(state.device, state.layerCells, size, layerCellsSpec())
  return state.layerCells?.view
}

export function createPagedShadowMarking(
  device: GPUDevice,
  res: PagedShadowResources,
): PagedShadowMarking {
  const params = uniformBuffer(
    device,
    'pagedShadow.marking.params',
    PAGED_SHADOW_MARKING_PARAMS_BYTES,
  )
  // The per-page slots lie at the device's dynamic-offset alignment.
  const slots = uniformSlots(device.limits, PER_PAGE_SLOTS, PAGED_SHADOW_PER_PAGE_BIN_WORDS)
  const perPage = uniformBuffer(device, 'pagedShadow.marking.perPage', slots.bytes)
  const paramData = new ArrayBuffer(PAGED_SHADOW_MARKING_PARAMS_BYTES)
  const pipes = pagedShadowMarkingPipes(device, res.layout)
  const tables = pagedShadowFrameSetHeld<TableGroups>()
  const group = tablesGroup(device, res, params)
  const state: MarkingState = {
    device,
    res,
    params,
    group,
    paramF32: new Float32Array(paramData),
    paramU32: new Uint32Array(paramData),
    pipes,
    clears: {
      device,
      res,
      pipes,
      perPage,
      slots,
      // Laid as the buffer; the padding past each slot's words stays zero, never compared.
      perPageData: new Uint32Array(slots.bytes / 4),
      tableGroups: () => pagedShadowPerFrameSet(tables, res, newTableGroups, undefined),
    },
    pixelsView: createPixelsView(device, params),
    strandsView: createPixelsView(device, params),
    samplesView: createSamplesView(device, params),
    frontSamplesView: createSamplesView(device, params, true),
    prune: createPrune(device),
    froxels: createFroxelMarking(device, pipes, params),
    dense: {},
    froxelContext: {
      perspective: true,
      throttled: false,
      groups: {},
      tablesGroup: group,
      specs: PAGED_SHADOW_PIXELS_SPECS,
    },
  }
  return {
    encode: (pass, frame) => encodeMarking(state, pass, frame),
    params,
    layerCells: (size) => layerCellsOf(state, size),
    holdsPages: () => !!pipes.heldPages().pipeline,
    atlasBuffer: () => (state.dense.marked ? state.dense.rects : undefined),
    destroy: () => releaseMarking(state),
  }
}
