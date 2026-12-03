/**
 * THE CLASSIC SHADOW MAPS' DEPTH PASSES (`shadowVirtualEnable` off), in order: the atlas cleared, the cached depths copied into
 * the tiles (a triangle over each tile, `atlasCopyWgsl.ts`), the casters drawn over them with a depth test (`atlasRasterWgsl.ts`), then the tiles joined to the
 * pool the readers sample (`pagedShadowAtlasCopyOut`). The atlas has a layer for the dynamic casters and, where the pages are cached, one for the static casters; each layer is its own render pass over the records of its own, sorted by page and layer after the cull's bin (`atlasBinWgsl.ts`). The voxel rows keep the pool raster
 * (`renderEncode.ts`); the software raster is off in a classic frame (`rasterSettings`), every cluster being drawn here with the map's depth bias: the copy out joins by maximum, so what the voxel rows wrote to the pool stays.
 */
import {
  COMPUTE,
  computeBufferEntry,
  computeTextureEntry,
  sequentialEntries,
} from '../../../../gpu/core/computeBindings.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { NO_RASTERS, type GraphRasters } from '../../../../materials/graph/graphRasters.ts'
import { shadowMasks } from '../../../../visibility/shader/maskSets.ts'
import { shadowWpo } from '../../../../visibility/shader/wpoSets.ts'
import {
  preparedPipeline,
  type PreparedPipeline,
} from '../../../../lighting/deferred/fullscreen.ts'
import {
  pagedShadowComputePipe,
  type PagedShadowComputePipe,
} from '../../../../lighting/shadows/pagedShadow/passKit.ts'
import {
  PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS,
  PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS,
} from '../../pagedShadow/render/renderRasterWgsl.ts'
import { RENDER_LABEL } from '../../../../diagnostic/time/stage/passLabels.ts'
import { TIERS, madeLater } from '../../pagedShadow/render/renderPipes.ts'
import {
  PAGED_SHADOW_RENDER_ARGS_BIN,
  PAGED_SHADOW_RENDER_FAMILY,
  pagedShadowRenderTierCorners,
  pagedShadowRenderTierFamily,
} from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import {
  pagedShadowBindGroupEntries,
  pagedShadowBindGroupLayoutEntries,
  pagedShadowFrameSetHeld,
  pagedShadowSpecGroup,
  type PagedShadowPerFrameSet,
  type PagedShadowResources,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import {
  atlasTileAt,
  type AtlasPlan,
} from '../../../../lighting/shadows/classic/atlas/atlasPlan.ts'
import {
  ATLAS_COPY_ATLAS_BINDING,
  ATLAS_COPY_GROUPS_ACROSS,
  atlasCopySpecs,
  pagedShadowAtlasCopyInWgsl,
  pagedShadowAtlasCopyOutWgsl,
} from './atlasCopyWgsl.ts'
import { ATLAS_DEPTH_FORMAT, pagedShadowAtlasRasterWgsl } from './atlasRasterWgsl.ts'
import { ATLAS_RASTER_BINDING } from './atlasTileWgsl.ts'
import {
  ATLAS_BIN_ATLAS_BINDING,
  ATLAS_BIN_COUNT_ENTRY,
  ATLAS_BIN_OFFSETS_ENTRY,
  ATLAS_BIN_SCATTER_ENTRY,
  ATLAS_BIN_TIERS,
  atlasBinCountWords,
  atlasBinDrawOffset,
  pagedShadowAtlasBinWgsl,
} from './atlasBinWgsl.ts'
import { arrayView, eachLayerView } from '../../../../gpu/core/textureViews.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { preparedPipelines } from '../../../../gpu/core/preparedPipelines.ts'

const LABEL = `${RENDER_LABEL}.atlas`
/** The labels of the atlas's draws, sort and copy out in a view pass's first raster call and in its
 *  second (after the occlusion's second cull), apart for a reader of the passes' times. */
const CALLS = { first: `${LABEL}.raster`, second: `${LABEL}.rasterSecond` }
/** Which raster call of a view pass draws into the atlas (`CALLS`). */
export type AtlasCall = keyof typeof CALLS
/** The compute passes of each call, the second sort's and the copy out's: one descriptor each, read at each frame. */
const SORT_PASSES: Record<AtlasCall, GPUComputePassDescriptor> = {
  first: { label: `${CALLS.first}.sort` },
  second: { label: `${CALLS.second}.sort` },
}
const OUT_PASSES: Record<AtlasCall, GPUComputePassDescriptor> = {
  first: { label: `${CALLS.first}.out` },
  second: { label: `${CALLS.second}.out` },
}
/** The stages of the vertex and the fragment, read where a layout is made (the GPU globals do not exist at load). */
const vertexFragment = () => GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT

/** The tiers a list of tiers drawn holds for the atlas and for the pool raster, made once a list: the
 *  lists a frame draws are held ones (`pagedShadowRenderTiersDrawn`), never written again. */
const tiersSplit = new WeakMap<readonly number[], { atlas: number[]; pool: number[] }>()
const splitOf = (drawn: readonly number[]) => {
  let split = tiersSplit.get(drawn)
  if (!split) {
    const voxel = (t: number) => pagedShadowRenderTierFamily(t) === PAGED_SHADOW_RENDER_FAMILY.voxel
    split = { atlas: drawn.filter((t) => !voxel(t)), pool: drawn.filter(voxel) }
    tiersSplit.set(drawn, split)
  }
  return split
}

/** The tiers the atlas draws: those of the one-sided and two-sided families (the voxel rows keep the pool raster). */
export const atlasTiers = (drawn: readonly number[]): readonly number[] => splitOf(drawn).atlas

/** The tiers the pool raster still draws in a classic frame: the voxel rows'. */
export const poolTiers = (drawn: readonly number[]): readonly number[] => splitOf(drawn).pool

interface AtlasTexture {
  texture: GPUTexture
  /** One 2D view a layer, for the attachments. */
  layers: GPUTextureView[]
  array: GPUTextureView
  width: number
  height: number
}

/** The atlas's pipelines and texture of a raster context: the casters' draw a layer and tier, the copy in a layer, the layouts, and the depth texture held. */
export interface AtlasRaster {
  device: GPUDevice
  layout: PagedShadowLayout
  raster1: GPUBindGroupLayout
  copyGroup: GPUBindGroupLayout
  /** The casters' pipelines, a tier each (undefined for a voxel tier), made when first asked. */
  tiers: (PreparedPipeline<GPURenderPipeline> | undefined)[]
  /** The second sort's pipes by the texture layers they sort into, and its buffers (the second list, the counts, the draw arguments), grown as the frame needs. */
  sort: Map<number, PagedShadowComputePipe[]>
  sortBuffers?: {
    sorted: GPUBuffer
    counts: GPUBuffer
    draws: GPUBuffer
    sortedBytes: number
    buckets: number
  }
  copyIn: PreparedPipeline<GPURenderPipeline>[]
  /** The copy out's pipe by the layers it joins (its text is assembled once). */
  copyOut: Map<number, PagedShadowComputePipe>
  texture?: AtlasTexture
  /** What a frame of the atlas works with, one object written again at each frame (`beginAtlas`). */
  passes?: AtlasPasses
  /** The groups a frame binds, made again only when what they bind moved, the two frame sets in turn each held
   *  (`atlasGroups`). */
  groups: PagedShadowPerFrameSet<AtlasGroups>
  /** The render passes' descriptors by layer — the clear's and each raster call's (`CALLS`) —, made the first time a
   *  layer is drawn, the layer's view set at each frame. */
  descriptors: Record<'clear' | AtlasCall, GPURenderPassDescriptor[]>
  /** Its texture and second sort's buffers retired, each with its own bytes: a context made again
   *  during an image whose commands may still bind them (`pagedShadowRenderContext`). */
  retire(): void
  /** Its texture and second sort's buffers destroyed at once: the set they belong to was retired
   *  whole, its bytes declared there (`retireEnginePagedShadow`), and is let go after the image. */
  destroy(): void
}

/** The groups a frame of the atlas binds (`atlasGroups`): the copy in's, the casters' group 1, the copy out's two and
 *  the second sort's. */
interface AtlasGroups {
  copyIn: GPUBindGroup
  raster1: GPUBindGroup
  out0: GPUBindGroup
  out1: GPUBindGroup
  sort: GPUBindGroup
}

/** The casters' pipelines: a tier a pipeline, the one-sided rows' culling the back faces, the two-sided rows' none. */
function casterTiers(device: GPUDevice, module: GPUShaderModule, layout: GPUPipelineLayout) {
  return TIERS.map((t) => {
    const family = pagedShadowRenderTierFamily(t)
    if (family === PAGED_SHADOW_RENDER_FAMILY.voxel) return undefined
    const make = () =>
      preparedPipeline(device, {
        label: `${LABEL}.raster.${t}`,
        layout,
        vertex: {
          module,
          entryPoint: 'pagedShadowRenderVs',
          constants: { PAGED_SHADOW_RENDER_CORNERS: pagedShadowRenderTierCorners(t) },
        },
        fragment: { module, entryPoint: 'pagedShadowRenderFs', targets: [] },
        primitive: {
          topology: 'triangle-list',
          frontFace: 'ccw',
          cullMode: family === PAGED_SHADOW_RENDER_FAMILY.twoSided ? 'none' : 'back',
        },
        depthStencil: {
          format: ATLAS_DEPTH_FORMAT,
          depthWriteEnabled: true,
          depthCompare: 'greater',
        },
      })
    // A tier is compiled when a frame first draws it.
    return madeLater(make)
  })
}

/** The copy in's group layout and its pipelines for `layout`, a layer each (`ATLAS_STATIC`): the cached depths copied into the tiles. */
function copyInPipes(device: GPUDevice, layout: PagedShadowLayout) {
  const copyGroup = device.createBindGroupLayout({
    label: `${LABEL}.copy`,
    entries: [
      computeBufferEntry(ATLAS_COPY_ATLAS_BINDING, 'read-only-storage', GPUShaderStage.FRAGMENT),
      ...pagedShadowBindGroupLayoutEntries(atlasCopySpecs('read'), GPUShaderStage.FRAGMENT),
    ],
  })
  const copyModule = device.createShaderModule({
    label: `${LABEL}.copyIn`,
    code: pagedShadowAtlasCopyInWgsl(layout),
  })
  const copyLayout = device.createPipelineLayout({ bindGroupLayouts: [copyGroup] })
  const copyIn = [0, 1].map((layer) =>
    preparedPipeline(device, {
      label: `${LABEL}.copyIn${layer}`,
      layout: copyLayout,
      vertex: { module: copyModule, entryPoint: 'pagedShadowAtlasCopyVs' },
      fragment: {
        module: copyModule,
        entryPoint: 'pagedShadowAtlasCopyFs',
        targets: [],
        constants: { ATLAS_STATIC: layer },
      },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: ATLAS_DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'always' },
    }),
  )
  return { copyGroup, copyIn }
}

/** What the atlas's render pipelines are made of: the shadow page group (`pageLayout`, the device's one), the set's layout
 *  and the session's graphs (`held`, the casters' cutouts and offsets), which the casters' text and the copy in's are made of. */
interface AtlasSource {
  pageLayout: GPUBindGroupLayout
  layout: PagedShadowLayout
  held: GraphRasters
}

/** The atlas's layouts and render pipelines — the casters' group 1 and a pipeline a tier, the copy in's group and a pipeline a
 *  layer —, made once a device and texts (the casters' and the copy in's, which key them): every atlas of a layout and of the
 *  session's graphs binds the same ones, so a set made again finds them as they were asked or compiled, and what asks them
 *  ahead of the frame that binds them (`atlasStages`) asks those. Each module is made from its generator, named at its call,
 *  which the list of the engine's texts reads (`../../../../gpu/core/engineShaders.test.ts`). */
const atlasPipes = oncePerDevice((device: GPUDevice) =>
  preparedPipelines(
    ({ pageLayout, layout, held }: AtlasSource) => {
      const raster1 = device.createBindGroupLayout({
        label: `${LABEL}.raster1`,
        entries: [
          computeBufferEntry(0, 'read-only-storage', GPUShaderStage.VERTEX),
          ...pagedShadowBindGroupLayoutEntries(
            PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS,
            GPUShaderStage.VERTEX,
          ),
          ...pagedShadowBindGroupLayoutEntries(
            PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS,
            vertexFragment(),
          ),
          computeBufferEntry(ATLAS_RASTER_BINDING, 'read-only-storage', vertexFragment()),
        ],
      })
      const rasterModule = device.createShaderModule({
        label: `${LABEL}.raster`,
        code: pagedShadowAtlasRasterWgsl(layout, shadowMasks(held), shadowWpo(held)),
      })
      const rasterLayout = device.createPipelineLayout({ bindGroupLayouts: [pageLayout, raster1] })
      const tiers = casterTiers(device, rasterModule, rasterLayout)
      return { raster1, tiers, ...copyInPipes(device, layout) }
    },
    // Keyed by the two modules' texts, side by side: a key, never one shader.
    ({ layout, held }) =>
      [
        pagedShadowAtlasRasterWgsl(layout, shadowMasks(held), shadowWpo(held)),
        pagedShadowAtlasCopyInWgsl(layout),
      ].join('\n'),
  ),
)

/** The atlas's pipelines of `device` for `layout` on the shadow page group `pageLayout`, its cutouts and offsets the session's
 *  (`held`): the device's ones (`atlasPipes`). */
const atlasPipesOf = (
  device: GPUDevice,
  layout: PagedShadowLayout,
  pageLayout: GPUBindGroupLayout,
  held: GraphRasters,
) => atlasPipes(device).of({ pageLayout, layout, held })

/**
 * The pipelines a classic frame's atlas binds over `layout` (`atlasCompiled`) — the copy in of each of its `layers`, the copy out,
 * the second sort's three over `buckets` texture layers, the casters' of each of `tiers` —, the ones every atlas of that layout and
 * of the session's graphs (`held`) binds: what the plan of a set asks of the device with the rest of its frame's pipelines, all at
 * once, before a frame binds them (`../../pagedShadow/frame/pagedShadowPipelines.ts`).
 */
export function atlasStages(
  device: GPUDevice,
  layout: PagedShadowLayout,
  pageLayout: GPUBindGroupLayout,
  held: GraphRasters,
  { layers, buckets, tiers }: { layers: number; buckets: number; tiers: readonly number[] },
) {
  const pipes = atlasPipesOf(device, layout, pageLayout, held)
  return [
    ...pipes.copyIn.slice(0, layers),
    copyOutPipeOf(device, layout, layers).prepared,
    ...sortPipesOf(device, buckets, layers).map((pipe) => pipe.prepared),
    ...tiers.map((t) => pipes.tiers[t]),
  ].filter((stage) => stage !== undefined)
}

/** The atlas for `layout` on the shadow page group `pageLayout`, its cutouts and offsets the session's (`held`): the device's
 *  pipelines for them (`atlasPipesOf`), and the atlas's own sort, copy out and texture. */
export function createAtlasRaster(
  device: GPUDevice,
  layout: PagedShadowLayout,
  pageLayout: GPUBindGroupLayout,
  held: GraphRasters = NO_RASTERS,
): AtlasRaster {
  const { raster1, tiers, copyGroup, copyIn } = atlasPipesOf(device, layout, pageLayout, held)
  const atlas: AtlasRaster = {
    device,
    layout,
    raster1,
    copyGroup,
    tiers,
    sort: new Map(),
    copyIn,
    copyOut: new Map(),
    groups: pagedShadowFrameSetHeld<AtlasGroups>(),
    descriptors: { clear: [], first: [], second: [] },
    retire() {
      if (atlas.texture) retire(device, atlas.texture.texture)
      atlas.texture = undefined
      retireSortBuffers(atlas)
    },
    destroy() {
      atlas.texture?.texture.destroy()
      atlas.texture = undefined
      const sort = atlas.sortBuffers
      atlas.sortBuffers = undefined
      sort?.sorted.destroy()
      sort?.counts.destroy()
      sort?.draws.destroy()
    },
  }
  return atlas
}

/** The copy out's pipe of `device` for `layout` and `layers` layers: the device's one for that text and those layers
 *  (`pagedShadowComputePipe`). */
const copyOutPipeOf = (device: GPUDevice, layout: PagedShadowLayout, layers: number) =>
  pagedShadowComputePipe(
    device,
    `${LABEL}.copyOut`,
    pagedShadowAtlasCopyOutWgsl(layout),
    'pagedShadowAtlasCopyOut',
    [
      [
        computeBufferEntry(ATLAS_COPY_ATLAS_BINDING, 'read-only-storage'),
        ...pagedShadowBindGroupLayoutEntries(atlasCopySpecs('atomic'), COMPUTE),
      ],
      [computeTextureEntry(0, 'depth', '2d-array')],
    ],
    { ATLAS_LAYERS: layers },
  )

/** The copy out's pipe of `atlas` for `layers` layers (`copyOutPipeOf`), found once. */
function copyOutPipe(atlas: AtlasRaster, layers: number) {
  let pipe = atlas.copyOut.get(layers)
  if (!pipe) atlas.copyOut.set(layers, (pipe = copyOutPipeOf(atlas.device, atlas.layout, layers)))
  return pipe
}

/** The second sort's three pipes (count, offsets, scatter) of `device` for `buckets` texture layers of `layers` a page: the
 *  device's ones for those counts (`pagedShadowComputePipe`). */
function sortPipesOf(device: GPUDevice, buckets: number, layers: number) {
  const code = pagedShadowAtlasBinWgsl()
  const groups = [
    [
      computeBufferEntry(ATLAS_BIN_ATLAS_BINDING, 'read-only-storage'),
      computeBufferEntry(1, 'read-only-storage'),
      computeBufferEntry(2, 'read-only-storage'),
      computeBufferEntry(3, 'storage'),
      computeBufferEntry(4, 'storage'),
      computeBufferEntry(5, 'storage'),
    ],
  ]
  return [ATLAS_BIN_COUNT_ENTRY, ATLAS_BIN_OFFSETS_ENTRY, ATLAS_BIN_SCATTER_ENTRY].map((entry) =>
    pagedShadowComputePipe(device, `${LABEL}.${entry}`, code, entry, groups, {
      ATLAS_BUCKETS: buckets,
      ATLAS_LAYERS: layers,
    }),
  )
}

/** The second sort's pipes of `atlas` for `buckets` texture layers of `layers` a page (`sortPipesOf`), found once. */
function sortPipes(atlas: AtlasRaster, buckets: number, layers: number) {
  const key = buckets * 4 + layers
  let pipes = atlas.sort.get(key)
  if (!pipes) atlas.sort.set(key, (pipes = sortPipesOf(atlas.device, buckets, layers)))
  return pipes
}

/** The second sort's buffers, made again only when the sorted list or the texture layers outgrow them; the old ones are retired. */
function sortBuffersFor(atlas: AtlasRaster, sortedBytes: number, buckets: number) {
  const held = atlas.sortBuffers
  if (held && held.sortedBytes >= sortedBytes && held.buckets >= buckets) return held
  retireSortBuffers(atlas)
  const make = (label: string, size: number, usage: number) =>
    atlas.device.createBuffer({ label: `${LABEL}.${label}`, size, usage })
  return (atlas.sortBuffers = {
    sorted: make('sorted', sortedBytes, GPUBufferUsage.STORAGE),
    counts: make(
      'counts',
      atlasBinCountWords(buckets) * 4,
      GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    ),
    draws: make(
      'draws',
      ATLAS_BIN_TIERS.length * buckets * 16,
      GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    ),
    sortedBytes,
    buckets,
  })
}

/** The second sort's buffers retired, each with its own bytes: the passes of this encoder may still
 *  name them, so they are destroyed after the frame's submit. */
function retireSortBuffers(atlas: AtlasRaster) {
  const held = atlas.sortBuffers
  if (!held) return
  retire(atlas.device, held.sorted)
  retire(atlas.device, held.counts)
  retire(atlas.device, held.draws)
  atlas.sortBuffers = undefined
}

/** The atlas texture for `layers` layers of at least `width` by `height`, held and made again only when it must grow or change its layers. */
function atlasTexture(atlas: AtlasRaster, width: number, height: number, layers: number) {
  const held = atlas.texture
  if (held && held.width >= width && held.height >= height && held.layers.length === layers)
    return held
  // The old texture may be named by passes already recorded in this encoder: it is retired, destroyed after the frame's submit.
  if (held) retire(atlas.device, held.texture)
  const w = Math.max(width, held?.width ?? 0)
  const h = Math.max(height, held?.height ?? 0)
  const texture = atlas.device.createTexture({
    label: `${LABEL}.depth`,
    size: [w, h, layers],
    format: ATLAS_DEPTH_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  return (atlas.texture = {
    texture,
    layers: eachLayerView(texture, layers),
    array: arrayView(texture),
    width: w,
    height: h,
  })
}

/** What a frame of the atlas draws with: the plan (the tiles and the atlas's size), the atlas buffer the dense marking wrote — none while
 *  its pipeline compiles: the frame asks the atlas's pipelines for its plan then (`beginAtlas`) —, the maps there are and whether the
 *  static layer is kept. */
export interface AtlasFrame {
  plan: Pick<AtlasPlan, 'words' | 'width' | 'height' | 'pages' | 'leftCount'>
  buffer: GPUBuffer | undefined
  mapCount: number
  cached: boolean
}

/** A frame of the atlas whose buffer the dense marking wrote. */
type MarkedFrame = AtlasFrame & { buffer: GPUBuffer }

const marked = (frame: AtlasFrame): frame is MarkedFrame => frame.buffer !== undefined

/** What a frame of the atlas works with between the clear and copy in and the draws, held by the atlas (`passes`) and
 *  written again at each frame (`beginAtlas`), as the raster's own work is (`PagedShadowRasterWork`). */
export interface AtlasPasses {
  atlas: AtlasRaster
  frame: MarkedFrame
  /** The tiers the draws bind (`atlasTiers` of the frame's), every one compiled (`beginAtlas`). */
  tiers: readonly number[]
  /** The atlas's layers a page: 2 where the static layer is kept. */
  layers: number
  texture: AtlasTexture
  /** The second sort's buffers: the second list the draws read, the counts, the draw arguments. */
  sort: NonNullable<AtlasRaster['sortBuffers']>
  /** The cull's sorted list, which the second sort reads, and the raster's arguments it dispatches on. */
  sorted: GPUBuffer
  args: GPUBuffer
  groups: AtlasGroups
  /** The copy out's pipeline for the frame's layers. */
  out: GPUComputePipeline
}

/** The clear's render pass of layer `at`, its view set at each frame. */
const clearPass = (at: number): GPURenderPassDescriptor => ({
  label: `${LABEL}.clear ${at}`,
  colorAttachments: [],
  depthStencilAttachment: {
    view: undefined as never,
    depthClearValue: 0,
    depthLoadOp: 'clear',
    depthStoreOp: 'store',
  },
})

/** A raster call's render pass of layer `at`, labelled `label`, its view set at each frame. */
const rasterPass = (label: string, at: number): GPURenderPassDescriptor => ({
  label: `${label} ${at}`,
  colorAttachments: [],
  depthStencilAttachment: { view: undefined as never, depthLoadOp: 'load', depthStoreOp: 'store' },
})

/** Each of the atlas's layers (`layers` a page) cleared to zero in a render pass of its own, and a
 *  triangle drawn over each tile of its page the plan placed by its copy pipeline (the cached depths
 *  copied in). */
function clearAtlas(encoder: GPUCommandEncoder, passes: AtlasPasses) {
  const { atlas, frame, texture, layers, groups } = passes
  const { words } = frame.plan
  for (let at = 0; at < texture.layers.length; at++) {
    const page = Math.floor(at / layers)
    const descriptor = (atlas.descriptors.clear[at] ??= clearPass(at))
    descriptor.depthStencilAttachment!.view = texture.layers[at]!
    const pass = encoder.beginRenderPass(descriptor)
    pass.setPipeline(atlas.copyIn[at % layers]!.get()!)
    pass.setBindGroup(0, groups.copyIn)
    for (let map = 0; map < frame.mapCount; map++) {
      // A tile's words: its corner (x | y << 16), its side, whether it was placed, the atlas page it lies in.
      const tile = atlasTileAt(map)
      if (!words[tile + 3] || words[tile + 7] !== page) continue
      const x = words[tile]! & 0xffff,
        y = words[tile]! >>> 16,
        side = words[tile + 1]!
      pass.setViewport(x, y, side, side, 0, 1)
      pass.setScissorRect(x, y, side, side)
      pass.draw(3, 1, 0, map)
    }
    pass.end()
  }
}

/** Whether every pipeline a frame of the atlas binds is compiled — the copy in of each of its `layers`, the copy out, the second sort's
 *  three over `buckets`, the casters' of each of `tiers` —, each one missing asked now, so that the missing compile together. */
function atlasCompiled(
  atlas: AtlasRaster,
  layers: number,
  buckets: number,
  tiers: readonly number[],
) {
  let ready = !!copyOutPipe(atlas, layers).pipeline
  for (let layer = 0; layer < layers; layer++) if (!atlas.copyIn[layer]!.get()) ready = false
  const pipes = sortPipes(atlas, buckets, layers)
  for (let k = 0; k < pipes.length; k++) if (!pipes[k]!.pipeline) ready = false
  for (let k = 0; k < tiers.length; k++) if (!atlas.tiers[tiers[k]!]!.get()) ready = false
  return ready
}

/**
 * The atlas cleared and filled from the pool, before the frame's view passes: each layer a render pass that clears its layer to zero and draws a triangle over each tile (the cached
 * depths copied in). Returns the passes' state for the draws of `tiers` and the copy out — the atlas's own object (`passes`), written again —, none
 * while a pipeline they bind still compiles (`atlasCompiled`) or the dense marking wrote no buffer: the frame draws every row the pool raster's way then, for no tile, and none is left
 * out. The pipelines are asked by the frame that plans the atlas before its marking ran, beside the marking's own compile: the first frame it runs draws into the atlas, where they
 * were asked by that frame, a compile later. `buffers` are the raster's lists: the cull's `sorted` list and the `args` the second sort reads.
 */
export function beginAtlas(
  encoder: GPUCommandEncoder,
  atlas: AtlasRaster,
  res: PagedShadowResources,
  frame: AtlasFrame,
  buffers: Partial<Record<'sorted' | 'args', GPUBuffer>>,
  tiers: readonly number[],
): AtlasPasses | undefined {
  const sorted = buffers.sorted!,
    args = buffers.args!
  const layers = frame.cached ? 2 : 1
  const total = layers * frame.plan.pages
  const sort = sortBuffersFor(atlas, sorted.size, total)
  if (!atlasCompiled(atlas, layers, sort.buckets, tiers) || !marked(frame)) return undefined
  const passes = (atlas.passes ??= {
    ...{ atlas, frame, tiers, layers, sort, sorted, args },
    // Written below, as every field, at each frame.
    ...{ texture: undefined as never, groups: undefined as never, out: undefined as never },
  })
  passes.frame = frame
  passes.tiers = tiers
  passes.layers = layers
  passes.texture = atlasTexture(atlas, frame.plan.width, frame.plan.height, total)
  passes.sort = sort
  passes.sorted = sorted
  passes.args = args
  passes.out = copyOutPipe(atlas, layers).pipeline!
  passes.groups = atlasGroups(passes, res)
  clearAtlas(encoder, passes)
  return passes
}

/** The groups `passes` bind this frame, held by its atlas: made again only when what they bind moved — the frame set's
 *  tables and the pool, the atlas buffer, the cull's list and the arguments, the second sort's buffers, the texture, the
 *  layers —, the two frame sets in turn each held (`pagedShadowFrameSetHeld`, the engine's bind cache). */
function atlasGroups(passes: AtlasPasses, res: PagedShadowResources) {
  const { identity, slots } = passes.atlas.groups
  const next = identity.next
  next[0] = res.current
  next[1] = res.pagePool
  next[2] = passes.frame.buffer
  next[3] = passes.sorted
  next[4] = passes.args
  next[5] = passes.sort
  next[6] = passes.texture
  next[7] = passes.layers
  if (identity.moved()) slots[identity.slot] = makeGroups(passes, res)
  return slots[identity.slot]!
}

/** The groups of `passes` over the tables of `res.current` (`atlasGroups`). */
function makeGroups(passes: AtlasPasses, res: PagedShadowResources): AtlasGroups {
  const { atlas, frame, sort, sorted, args, texture, layers } = passes
  const { device } = atlas
  const atlasEntry = { binding: ATLAS_COPY_ATLAS_BINDING, resource: { buffer: frame.buffer } }
  const outPipe = copyOutPipe(atlas, layers)
  const read = atlasCopySpecs('read'),
    atomic = atlasCopySpecs('atomic')
  return {
    copyIn: pagedShadowSpecGroup(device, atlas.copyGroup, res, read, `${LABEL}.copyIn`, [
      atlasEntry,
    ]),
    raster1: device.createBindGroup({
      label: `${LABEL}.raster1`,
      layout: atlas.raster1,
      entries: [
        ...sequentialEntries([{ buffer: sort.sorted }]),
        ...pagedShadowBindGroupEntries(res, PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS),
        ...pagedShadowBindGroupEntries(res, PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS),
        { binding: ATLAS_RASTER_BINDING, resource: { buffer: frame.buffer } },
      ],
    }),
    out0: pagedShadowSpecGroup(device, outPipe.groups[0]!, res, atomic, `${LABEL}.out0`, [
      atlasEntry,
    ]),
    out1: device.createBindGroup({
      label: `${LABEL}.out1`,
      layout: outPipe.groups[1]!,
      entries: [{ binding: 0, resource: texture.array }],
    }),
    sort: device.createBindGroup({
      label: `${LABEL}.sort`,
      layout: sortPipes(atlas, sort.buckets, layers)[0]!.groups[0]!,
      entries: sequentialEntries([
        { buffer: frame.buffer },
        { buffer: args },
        { buffer: sorted },
        { buffer: sort.counts },
        { buffer: sort.sorted },
        { buffer: sort.draws },
      ]),
    }),
  }
}

/**
 * One raster call's draws into the atlas: the cull's sorted records sorted again by tile (`atlasBinWgsl.ts`), then for each layer a render pass that loads it and draws the passes'
 * tiers by `drawIndirect` over the records of its own, every pipeline compiled (`beginAtlas`). The tiles join the pool in `copyOutAtlas`.
 */
export function drawAtlas(
  encoder: GPUCommandEncoder,
  passes: AtlasPasses,
  call: AtlasCall,
  pageGroup: GPUBindGroup,
) {
  const { atlas, frame, texture, sort } = passes
  sortRecords(encoder, passes, call)
  for (let at = 0; at < texture.layers.length; at++) {
    const descriptor = (atlas.descriptors[call][at] ??= rasterPass(CALLS[call], at))
    descriptor.depthStencilAttachment!.view = texture.layers[at]!
    const pass = encoder.beginRenderPass(descriptor)
    pass.setViewport(0, 0, frame.plan.width, frame.plan.height, 0, 1)
    pass.setBindGroup(0, pageGroup)
    pass.setBindGroup(1, passes.groups.raster1)
    for (let k = 0; k < passes.tiers.length; k++) {
      const t = passes.tiers[k]!
      pass.setPipeline(atlas.tiers[t]!.get()!)
      // The tiers the atlas draws are the first of the list (`ATLAS_BIN_TIERS`), so a tier's number is its place.
      pass.drawIndirect(sort.draws, atlasBinDrawOffset(t, at, sort.buckets))
    }
    pass.end()
  }
}

/** The records of the raster's draws (`args`) sorted by (tier, tile layer) into the second list, in a compute pass: clear the counts, count, lay the offsets and the draw arguments, scatter. */
function sortRecords(
  encoder: GPUCommandEncoder,
  { atlas, sort, layers, args, groups }: AtlasPasses,
  call: AtlasCall,
) {
  // Compiled, as the atlas's every pipeline, before the frame's passes were begun (`atlasCompiled`).
  const pipes = sortPipes(atlas, sort.buckets, layers)
  encoder.clearBuffer(sort.counts, 0, atlasBinCountWords(sort.buckets) * 4)
  const pass = encoder.beginComputePass(SORT_PASSES[call])
  pass.setBindGroup(0, groups.sort)
  pass.setPipeline(pipes[0]!.pipeline!)
  pass.dispatchWorkgroupsIndirect(args, PAGED_SHADOW_RENDER_ARGS_BIN * 4)
  pass.setPipeline(pipes[1]!.pipeline!)
  pass.dispatchWorkgroups(1)
  pass.setPipeline(pipes[2]!.pipeline!)
  pass.dispatchWorkgroupsIndirect(args, PAGED_SHADOW_RENDER_ARGS_BIN * 4)
  pass.end()
}

/** The tiles joined to the pool, in a compute pass: once an image after the last draw, or after each raster call that the occlusion pyramid is built over (it reads the pool). */
export function copyOutAtlas(encoder: GPUCommandEncoder, passes: AtlasPasses, call: AtlasCall) {
  const out = encoder.beginComputePass(OUT_PASSES[call])
  out.setPipeline(passes.out)
  out.setBindGroup(0, passes.groups.out0)
  out.setBindGroup(1, passes.groups.out1)
  out.dispatchWorkgroups(ATLAS_COPY_GROUPS_ACROSS, passes.frame.mapCount)
  out.end()
}
