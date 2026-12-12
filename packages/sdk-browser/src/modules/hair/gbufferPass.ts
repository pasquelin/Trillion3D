import { pipelineGroup } from '../../gpu/core/computeBindings.ts'
import { DEPTH_WRITTEN_WHOLE } from '../../scene/targetFormats.ts'
import { depthOnlyPass } from '../../gpu/core/passTargets.ts'
import { autoKernel } from '../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import { HAIR_DEPTH_WGSL, hairGbufferWgsl } from './gbufferWgsl.ts'
import { boundGroups } from '../../gpu/bind/boundGroups.ts'
import type { HairNodes } from './compactionPass.ts'
import type { HairTiles } from './tilesPass.ts'
import { preparedPipeline, UNCULLED_TRIANGLES } from '../../lighting/deferred/fullscreen.ts'
import { HAIR_ALL_TILES_DISPATCH, HAIR_ALL_TILES_DRAW } from './visibilityMath.ts'

/** A pipeline of the strands that writes no colour, its depth alone at most: `module`'s `vertex` then
 *  its `fragment`, both sides of a triangle drawn, `depthStencil` how the depth is tested and written. */
export const colourlessPipeline = (
  device: GPUDevice,
  label: string,
  module: GPUShaderModule,
  layout: GPUPipelineLayout | 'auto',
  vertex: string,
  fragment: string,
  depthStencil: GPUDepthStencilState,
) =>
  preparedPipeline(device, {
    label,
    layout,
    vertex: { module, entryPoint: vertex },
    fragment: { module, entryPoint: fragment, targets: [] },
    primitive: UNCULLED_TRIANGLES,
    depthStencil,
  })

/** A pipeline that draws the tiles with strands (`hairTileQuadVs` of `module`) and writes their depth
 *  alone (`colourlessPipeline`): `fragment` the entry that gives it, `depthStencil` how it is tested and written. */
export const tileQuadDepthPipeline = (
  device: GPUDevice,
  label: string,
  module: GPUShaderModule,
  layout: GPUPipelineLayout | 'auto',
  fragment: string,
  depthStencil: GPUDepthStencilState,
) => colourlessPipeline(device, label, module, layout, 'hairTileQuadVs', fragment, depthStencil)

/** The entries of the bindings `HAIR_TILE_SAMPLES_WGSL` declares, after the image block `image`. */
export const tileSampleEntries = (
  image: GPUBuffer,
  tiles: HairTiles,
  nodes: HairNodes,
  targets: { readonly nodeIndexView: GPUTextureView; readonly coverageView: GPUTextureView },
): GPUBindingResource[] => [
  { buffer: image },
  { buffer: tiles.data },
  targets.nodeIndexView,
  { buffer: nodes.nodeData },
  targets.coverageView,
]

/** The entries of the lists of the tiles with strands, after the image block `image`: the lists' counts
 *  and words, the descriptors `nodeIndex` and the samples — the bindings `SAMPLE_COVERAGE_WGSL` reads,
 *  and the first `hairGbufferWgsl` reads (`tileWalkEntries`). */
export const tileListEntries = (
  image: GPUBuffer,
  tiles: HairTiles,
  nodes: HairNodes,
  nodeIndex: GPUTextureView,
): GPUBindingResource[] => [
  { buffer: image },
  { buffer: tiles.counts },
  { buffer: tiles.data },
  nodeIndex,
  { buffer: nodes.nodeData },
]

/** The entries the walk over the tiles with strands binds first (`hairGbufferWgsl`), after the image
 *  block `image`: the lists, the descriptors, the samples (`tileListEntries`) and the hair-only depth. */
export const tileWalkEntries = (
  image: GPUBuffer,
  tiles: HairTiles,
  nodes: HairNodes,
  targets: { readonly nodeIndexView: GPUTextureView; readonly hairOnlyDepthView: GPUTextureView },
): GPUBindingResource[] => [
  ...tileListEntries(image, tiles, nodes, targets.nodeIndexView),
  targets.hairOnlyDepthView,
]

const onlyDepthKernel = autoKernel(
  `${HAIR_STRANDS_PASS_PREFIX}depth of the nearest strand`,
  hairGbufferWgsl(false),
  'hairGbuffer',
)
const surfaceKernel = autoKernel(
  `${HAIR_STRANDS_PASS_PREFIX}depth of the nearest strand and surfaces under full coverage`,
  hairGbufferWgsl(true),
  'hairGbuffer',
)
const depthModule = oncePerDevice((device) => device.createShaderModule({ code: HAIR_DEPTH_WGSL }))
const depthPipeline = oncePerDevice((device) =>
  tileQuadDepthPipeline(
    device,
    `${HAIR_STRANDS_PASS_PREFIX}depth under full coverage`,
    depthModule(device),
    'auto',
    'hairDepthFs',
    // The depth is written wherever the fragment is kept: the strands' is the surface's there.
    DEPTH_WRITTEN_WHOLE,
  ),
)

/** The pipelines of the passes after the material: the depth of the nearest strand alone, or with the
 *  patch of the surfaces and of their depth where the surfaces are handed (`patch`); none while one
 *  compiles. */
export function gbufferPipelines(device: GPUDevice, patch: boolean) {
  if (!patch) {
    const walk = onlyDepthKernel(device).get()
    return walk && { walk, depth: undefined }
  }
  const walk = surfaceKernel(device).get()
  const depth = depthPipeline(device).get()
  return walk && depth ? { walk, depth } : undefined
}

/** The surfaces' storage views the patch writes: the colours' and the words' (`SurfaceBuffer.stores`). */
type HairSurfaceStores = readonly [GPUTextureView, GPUTextureView]

/** The textures of the image the passes read and write (`HairImageTargets`). */
interface HairGbufferTargets {
  readonly nodeIndexView: GPUTextureView
  readonly coverageView: GPUTextureView
  readonly hairOnlyDepthView: GPUTextureView
}

/** The bind groups of the passes after the material, kept while the resources they name stay; `image`
 *  is the view's image block. */
export function gbufferBinds(image: GPUBuffer) {
  return {
    walk: boundGroups<HairTiles, HairNodes, HairGbufferTargets, HairSurfaceStores>(
      1,
      (device, pipeline, tiles, nodes, targets, stores) =>
        pipelineGroup(
          device,
          pipeline,
          stores
            ? [
                ...tileWalkEntries(image, tiles, nodes, targets),
                targets.coverageView,
                stores[0],
                stores[1],
              ]
            : tileWalkEntries(image, tiles, nodes, targets),
        ),
    ),
    depth: boundGroups<HairTiles, HairNodes, HairGbufferTargets>(
      1,
      (device, pipeline, tiles, nodes, targets) =>
        pipelineGroup(device, pipeline, tileSampleEntries(image, tiles, nodes, targets)),
    ),
  }
}

/**
 * Writes, in the compute `pass`, the depth of the nearest strand of every pixel of the tiles with
 * strands and, where `stores` (the surfaces) are given, empties in the same walk the surfaces the
 * strands cover wholly (`hairGbufferWgsl`).
 */
export function encodeHairGbuffer(
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  pipelines: NonNullable<ReturnType<typeof gbufferPipelines>>,
  binds: ReturnType<typeof gbufferBinds>,
  tiles: HairTiles,
  nodes: HairNodes,
  targets: HairGbufferTargets,
  stores: HairSurfaceStores | undefined,
) {
  pass.setPipeline(pipelines.walk)
  pass.setBindGroup(0, binds.walk(device, pipelines.walk, tiles, nodes, targets, stores))
  pass.dispatchWorkgroupsIndirect(tiles.dispatchArgs, HAIR_ALL_TILES_DISPATCH)
}

/** The pass that writes the depth of the surfaces the strands cover wholly: its descriptor, its depth
 *  view set in place for each image. */
export const gbufferDepthPass = () =>
  depthOnlyPass(`${HAIR_STRANDS_PASS_PREFIX}depth under full coverage`)

/** Draws the tiles with strands in `pass`, a render pass of `gbufferDepthPass`, over an image of `size`:
 *  the depth of the surfaces under full coverage becomes the strands' (`HAIR_DEPTH_WGSL`). */
export function encodeHairDepth(
  device: GPUDevice,
  pass: GPURenderPassEncoder,
  pipeline: GPURenderPipeline,
  binds: ReturnType<typeof gbufferBinds>,
  tiles: HairTiles,
  nodes: HairNodes,
  targets: HairGbufferTargets,
  size: readonly [number, number],
) {
  pass.setViewport(0, 0, size[0], size[1], 0, 1)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, binds.depth(device, pipeline, tiles, nodes, targets))
  pass.drawIndirect(tiles.drawArgs, HAIR_ALL_TILES_DRAW)
}
