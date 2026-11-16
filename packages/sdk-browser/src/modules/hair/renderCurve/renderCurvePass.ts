import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { autoKernel } from '../../../gpu/core/computeStages.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'
import { boundGroups } from '../../../gpu/bind/boundGroups.ts'
import { retire, retireOrDestroy } from '../../../gpu/core/frameRetire.ts'
import { uniformBlock, type UniformBlock } from '../../../gpu/core/uniformBlock.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../../diagnostic/time/stage/passLabels.ts'
import type { HairScene } from '../scene.ts'
import { RENDER_CURVE_BINNING_WGSL } from './binningWgsl.ts'
import { RENDER_CURVE_COMPACTION_WGSL } from './compactionWgsl.ts'
import { composeBinds, encodeRenderCurveCompose } from './composePass.ts'
import {
  RENDER_CURVE_CLUSTER_CULL_WGSL,
  RENDER_CURVE_CULL_LANES,
  RENDER_CURVE_INSTANCE_CULL_WGSL,
} from './cullWgsl.ts'
import { RENDER_CURVE_HZB_WGSL, renderCurveHzbLevels } from './hzbWgsl.ts'
import { RENDER_CURVE_INDIRECT_ARGS_WGSL } from './indirectArgsWgsl.ts'
import { RENDER_CURVE_PARAMS_BYTES } from './paramsWgsl.ts'
import {
  createRenderCurveBuffers,
  renderCurveMaxVisibleClusters,
  type RenderCurveBuffers,
} from './renderCurveBuffers.ts'
import { renderCurveCommon, type RenderCurveCommon } from './renderCurveMath.ts'
import {
  RENDER_CURVE_MAX_TILES_PER_SIDE,
  writeRenderCurveParams,
  type RenderCurveView,
} from './renderCurveParams.ts'
import {
  createRenderCurveScene,
  writeRenderCurveInstances,
  type RenderCurveSceneGpu,
} from './renderCurveScene.ts'
import { RENDER_CURVE_OUTPUT_FORMAT, RENDER_CURVE_RASTER_WGSL } from './rasterWgsl.ts'
import {
  RENDER_CURVE_SCENE_TILE_DEPTH_WGSL,
  RENDER_CURVE_TILE_DEPTH_FORMAT,
} from './sceneTileDepthWgsl.ts'

const PREFIX = `${HAIR_STRANDS_PASS_PREFIX}curve raster `
const kernel = (name: string, code: string, entry: string) =>
  autoKernel(`${PREFIX}${name}`, code, entry)
const kernels = {
  hzb: kernel('furthest depth', RENDER_CURVE_HZB_WGSL, 'hzbBuild'),
  tileDepth: kernel('scene tile depth', RENDER_CURVE_SCENE_TILE_DEPTH_WGSL, 'sceneTileDepth'),
  instanceCull: kernel('instance culling', RENDER_CURVE_INSTANCE_CULL_WGSL, 'instanceCulling'),
  clusterCull: kernel('cluster culling', RENDER_CURVE_CLUSTER_CULL_WGSL, 'clusterCulling'),
  indirectArgs: kernel('indirect args', RENDER_CURVE_INDIRECT_ARGS_WGSL, 'indirectArgs'),
  binning: kernel('binning', RENDER_CURVE_BINNING_WGSL, 'binning'),
  compaction: kernel('compaction', RENDER_CURVE_COMPACTION_WGSL, 'compaction'),
  raster: kernel('raster', RENDER_CURVE_RASTER_WGSL, 'rasterize'),
}

/** The pipelines of every stage on `device`, none while one compiles. */
function stagePipelines(device: GPUDevice) {
  const made = {
    hzb: kernels.hzb(device).get(),
    tileDepth: kernels.tileDepth(device).get(),
    instanceCull: kernels.instanceCull(device).get(),
    clusterCull: kernels.clusterCull(device).get(),
    indirectArgs: kernels.indirectArgs(device).get(),
    binning: kernels.binning(device).get(),
    compaction: kernels.compaction(device).get(),
    raster: kernels.raster(device).get(),
  }
  return Object.values(made).every(Boolean)
    ? (made as Record<keyof typeof made, GPUComputePipeline>)
    : undefined
}

type StagePipelines = NonNullable<ReturnType<typeof stagePipelines>>

/** The texture of the scene's depth per bin tile of an image (`RENDER_CURVE_TILE_DEPTH_FORMAT`): one texel a tile. */
const renderCurveTileDepthTexture = (device: GPUDevice, common: RenderCurveCommon) =>
  device.createTexture({
    label: `${PREFIX}scene tile depth`,
    size: { width: common.binTileRes[0], height: common.binTileRes[1] },
    format: RENDER_CURVE_TILE_DEPTH_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  })

/** The image the raster draws (`RENDER_CURVE_OUTPUT_FORMAT`), the size of the image, cleared before it is drawn. */
const renderCurveOutputTexture = (device: GPUDevice, common: RenderCurveCommon) =>
  device.createTexture({
    label: `${PREFIX}output`,
    size: { width: common.resolution[0], height: common.resolution[1] },
    format: RENDER_CURVE_OUTPUT_FORMAT,
    usage:
      GPUTextureUsage.STORAGE_BINDING |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.RENDER_ATTACHMENT,
  })

/** What an image of the curve raster reads: the scene (its strands cut into clusters), and the view. */
export interface RenderCurveSource extends RenderCurveView {
  readonly scene: HairScene
}

/** The targets of an image's size (`createRenderCurve`): the buffers the passes fill, the scene's depth per bin tile, the output
 *  and its clear, and the furthest depth pyramid's level blocks; made again where the sizes `common`, the instances or the visible
 *  clusters they were made for move. */
interface SizedTargets {
  readonly common: RenderCurveCommon
  readonly instances: number
  readonly maxVisible: number
  readonly buffers: RenderCurveBuffers
  readonly tileDepth: GPUTexture
  readonly tileDepthView: GPUTextureView
  readonly output: GPUTexture
  readonly outputView: GPUTextureView
  readonly clearOutput: GPURenderPassDescriptor
  readonly levelBlocks: readonly GPUBuffer[]
}

/** What one image's stages dispatch with, written in place by each image (`encodeRenderCurve`) and let go with the targets. */
interface CurveRun {
  pass: GPUComputePassEncoder
  made: StagePipelines
  common: RenderCurveCommon
  sceneDepth: GPUTextureView
  scene: RenderCurveSceneGpu
  sized: SizedTargets
  shared: GPUBuffer
}

/** What a view's curve raster holds from one image to the next, each made by the first image that needs it: a view that never
 *  runs the raster holds no buffer. */
interface CurveHeld {
  params?: UniformBlock
  scene?: RenderCurveSceneGpu
  sized?: SizedTargets
  /** The stages' pipelines, held once all compiled. */
  pipelines?: StagePipelines
  /** The sizes the image's settings gave (`curveCommon`), and those settings. */
  common?: RenderCurveCommon
  readonly commonAsked: Float64Array
  run?: CurveRun
  readonly groups: ReturnType<typeof stageGroups>
  readonly composeGroup: ReturnType<typeof composeBinds>
  /** Whether the image drawn last is in the output. */
  drawn: boolean
}

/**
 * THE CURVE RASTER'S STATE OF A VIEW (the pipeline of `renderCurve`): the shared block, the scene's clusters, the buffers its passes
 * fill (made again where the image's size or the scene moves) and the scene's depth per bin tile; given back with `release`, and
 * all of it, retired with the image that may still name it, with `dispose`. Only
 * the compute path exists: the device's rasterizer has no mesh shader to draw the clusters with.
 */
export function createRenderCurve(device: GPUDevice) {
  const held: CurveHeld = {
    commonAsked: new Float64Array(6),
    groups: stageGroups(device),
    composeGroup: composeBinds(),
    drawn: false,
  }
  const release = () => {
    releaseSize(device, held)
    held.scene?.dispose()
    held.scene = undefined
  }
  return {
    /** The image the raster drew, none where it drew nothing this image. */
    get output() {
      return held.drawn ? held.sized?.outputView : undefined
    },
    release,
    dispose() {
      release()
      retireOrDestroy(device, held.params?.buffer)
      held.params = undefined
    },
    /** The sizes of an image `width` by `height` under the raster's settings (`renderCurveCommon`), the ones made before while
     *  they are the same: an image makes none. */
    common: (
      width: number,
      height: number,
      binners: number,
      rasterizers: number,
      minCoverage: number,
      segmentCap: number,
    ) => curveCommon(held, width, height, binners, rasterizers, minCoverage, segmentCap),
    /**
     * Runs the curve raster's stages over the scene's depth `sceneDepth` of an image of `common`'s size, in one compute pass: the furthest
     * depth pyramid and the depth per tile, the cull of the instances then of their clusters, the count of the visible clusters, the
     * binning of their segments into tiles, the compaction of each tile's segments into z bins and the raster of the z bins into the output
     * (cleared first). Nothing while a stage compiles.
     */
    encode: (
      encoder: GPUCommandEncoder,
      common: RenderCurveCommon,
      sceneDepth: GPUTextureView,
      source: RenderCurveSource,
    ) => encodeRenderCurve(device, held, encoder, common, sceneDepth, source),
    /** Lays the image the raster drew this image on the lit image `target` (`encodeRenderCurveCompose`); nothing where it drew none. */
    compose(encoder: GPUCommandEncoder, target: GPUTextureView) {
      const curves = held.drawn ? held.sized?.outputView : undefined
      if (curves) encodeRenderCurveCompose(device, encoder, held.composeGroup, curves, target)
    },
  }
}

/** `renderCurveCommon` of these sizes and settings, held: made again only where one of them moved. */
function curveCommon(
  held: CurveHeld,
  width: number,
  height: number,
  binners: number,
  rasterizers: number,
  minCoverage: number,
  segmentCap: number,
) {
  const asked = held.commonAsked
  if (
    held.common &&
    asked[0] === width &&
    asked[1] === height &&
    asked[2] === binners &&
    asked[3] === rasterizers &&
    asked[4] === minCoverage &&
    asked[5] === segmentCap
  )
    return held.common
  asked[0] = width
  asked[1] = height
  asked[2] = binners
  asked[3] = rasterizers
  asked[4] = minCoverage
  asked[5] = segmentCap
  return (held.common = renderCurveCommon(
    width,
    height,
    binners,
    rasterizers,
    minCoverage,
    segmentCap,
  ))
}

/** Gives back the targets of the image's size, retired with the image that may still name them; the output then holds nothing, and
 *  the groups that named them — the stages' and the compose's — go with what they named: the targets, the scene's clusters, the
 *  scene's depth and the output's view. */
function releaseSize(device: GPUDevice, held: CurveHeld) {
  const { sized } = held
  held.sized = undefined
  held.run = undefined
  held.drawn = false
  if (!sized) return
  clearStageGroups(held.groups)
  held.composeGroup.clear()
  sized.buffers.destroy()
  retire(device, sized.tileDepth)
  retire(device, sized.output)
  for (const block of sized.levelBlocks) retire(device, block)
}

/** Whether `sized` was made for an image of `common`'s sizes, `instances` instances and at most `maxVisible` visible clusters. */
const sizedFor = (
  sized: SizedTargets | undefined,
  common: RenderCurveCommon,
  instances: number,
  maxVisible: number,
): sized is SizedTargets =>
  !!sized &&
  sized.common === common &&
  sized.instances === instances &&
  sized.maxVisible === maxVisible

/** The targets of an image of `common`'s size for `instances` instances, at most `maxVisible` clusters visible. */
function sizedTargets(
  device: GPUDevice,
  common: RenderCurveCommon,
  instances: number,
  maxVisible: number,
): SizedTargets {
  const tileDepth = renderCurveTileDepthTexture(device, common)
  const output = renderCurveOutputTexture(device, common)
  const outputView = output.createView()
  return {
    common,
    instances,
    maxVisible,
    buffers: createRenderCurveBuffers(device, common, instances, maxVisible),
    tileDepth,
    tileDepthView: tileDepth.createView(),
    output,
    outputView,
    clearOutput: {
      label: `${PREFIX}clear output`,
      colorAttachments: [{ view: outputView, loadOp: 'clear', storeOp: 'store' }],
    },
    levelBlocks: levelBlocksOf(device, common),
  }
}

/** A uniform block per level of the furthest depth pyramid of an image of `common`'s size, holding its level. */
const levelBlocksOf = (device: GPUDevice, common: RenderCurveCommon) =>
  Array.from({ length: renderCurveHzbLevels(...common.resolution) }, (_, level) => {
    const block = device.createBuffer({
      label: `${PREFIX}furthest depth level ${level}`,
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    device.queue.writeBuffer(block, 0, new Uint32Array([level, 0, 0, 0]))
    return block
  })

/** One image of the curve raster (`createRenderCurve`'s `encode`). */
function encodeRenderCurve(
  device: GPUDevice,
  held: CurveHeld,
  encoder: GPUCommandEncoder,
  common: RenderCurveCommon,
  sceneDepth: GPUTextureView,
  source: RenderCurveSource,
) {
  held.drawn = false
  const { instances } = source.scene
  const tiles = common.binTileRes
  if (
    !instances.length ||
    tiles[0] > RENDER_CURVE_MAX_TILES_PER_SIDE ||
    tiles[1] > RENDER_CURVE_MAX_TILES_PER_SIDE
  )
    return
  const made = (held.pipelines ??= stagePipelines(device))
  if (!made) return
  const capBytes = storageBufferCap(device.limits)
  if (held.scene?.scene !== source.scene) {
    held.scene?.dispose()
    held.scene = createRenderCurveScene(device, source.scene, capBytes)
  }
  const scene = held.scene
  const maxVisible = renderCurveMaxVisibleClusters(instances.length, capBytes)
  if (!sizedFor(held.sized, common, instances.length, maxVisible)) {
    releaseSize(device, held)
    held.sized = sizedTargets(device, common, instances.length, maxVisible)
  }
  const sized = held.sized!
  const params = (held.params ??= uniformBlock(
    device,
    `${PREFIX}parameters`,
    RENDER_CURVE_PARAMS_BYTES,
  ))
  writeRenderCurveParams(params.words, common, source, {
    instanceCount: instances.length,
    clusterCount: scene.clusterCount,
    strideWords: scene.strideWords,
    maxVisible,
  })
  params.send()
  writeRenderCurveInstances(device, scene, instances, source.eye)
  for (const buffer of sized.buffers.cleared) encoder.clearBuffer(buffer)
  encoder.beginRenderPass(sized.clearOutput).end()
  const pass = encoder.beginComputePass(PIPELINE_PASS)
  // Made empty once with the targets, every field written below before a stage reads it.
  const run = (held.run ??= {} as CurveRun)
  run.pass = pass
  run.made = made
  run.common = common
  run.sceneDepth = sceneDepth
  run.scene = scene
  run.sized = sized
  run.shared = params.buffer
  dispatchDepths(device, held.groups, run)
  dispatchCulls(device, held.groups, run, instances.length)
  dispatchRaster(device, held.groups, run)
  pass.end()
  held.drawn = true
}

/** The one compute pass of an image's stages. */
const PIPELINE_PASS: GPUComputePassDescriptor = { label: `${PREFIX}pipeline` }

/** A bind group of the resources `resources` in order, on `pipeline`'s group 0. */
const stageGroup = (
  device: GPUDevice,
  pipeline: GPUComputePipeline | GPURenderPipeline,
  resources: readonly GPUBindingResource[],
) =>
  device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: sequentialEntries(resources),
  })

/** The bind groups of the stages (`createRenderCurve`) on `device`, each kept while the targets of the image's size, the scene's
 *  clusters, the scene's depth and the shared block it names stay (`boundGroups`): an image that finds them all makes none. */
const stageGroups = (device: GPUDevice) => ({
  ...depthGroups(device),
  ...cullGroups(),
  ...rasterGroups(),
})

/** The groups of the furthest depth pyramid, a level each — as many as the pyramid of the widest image `device` draws has
 *  (`maxTextureDimension2D`: 14 at 16384 a side), the most an image's holds —, and of the depth per bin tile (`stageGroups`). */
function depthGroups(device: GPUDevice) {
  const widest = device.limits.maxTextureDimension2D
  return {
    hzb: boundGroups<SizedTargets, GPUTextureView, GPUBuffer, GPUBuffer>(
      renderCurveHzbLevels(widest, widest),
      (device, pipeline, sized, sceneDepth, shared, level) =>
        stageGroup(device, pipeline, [
          { buffer: shared },
          { buffer: level },
          sceneDepth,
          { buffer: sized.buffers.hzb },
        ]),
    ),
    tileDepth: boundGroups<SizedTargets, GPUTextureView, GPUBuffer>(
      1,
      (device, pipeline, sized, sceneDepth, shared) =>
        stageGroup(device, pipeline, [{ buffer: shared }, sceneDepth, sized.tileDepthView]),
    ),
  }
}

/** The groups of the culls of the instances and of their clusters, and of the count of the visible clusters (`stageGroups`). */
function cullGroups() {
  return {
    instanceCull: boundGroups<SizedTargets, RenderCurveSceneGpu, GPUBuffer>(
      1,
      (device, pipeline, { buffers }, scene, shared) =>
        stageGroup(device, pipeline, [
          { buffer: shared },
          { buffer: scene.instances },
          { buffer: buffers.instanceArgs },
          { buffer: buffers.visibleInstances },
          { buffer: buffers.counters },
          { buffer: buffers.hzb },
        ]),
    ),
    clusterCull: boundGroups<SizedTargets, RenderCurveSceneGpu, GPUBuffer>(
      1,
      (device, pipeline, { buffers }, scene, shared) =>
        stageGroup(device, pipeline, [
          { buffer: shared },
          { buffer: scene.instances },
          { buffer: buffers.instanceArgs },
          { buffer: buffers.visibleInstances },
          { buffer: buffers.visibleClusters },
          { buffer: buffers.counters },
          { buffer: scene.clusters },
          { buffer: buffers.hzb },
        ]),
    ),
    indirectArgs: boundGroups<SizedTargets, GPUBuffer, undefined>(
      1,
      (device, pipeline, { buffers }, shared) =>
        stageGroup(device, pipeline, [{ buffer: shared }, { buffer: buffers.counters }]),
    ),
  }
}

/** The groups of the binning, the compaction into z bins and the raster (`stageGroups`). */
function rasterGroups() {
  return {
    binning: boundGroups<SizedTargets, RenderCurveSceneGpu, GPUBuffer>(
      1,
      (device, pipeline, sized, scene, shared) =>
        stageGroup(device, pipeline, [
          { buffer: shared },
          { buffer: scene.instances },
          { buffer: scene.clusters },
          { buffer: sized.buffers.visibleClusters },
          { buffer: sized.buffers.counters },
          { buffer: sized.buffers.tileSegments },
          { buffer: sized.buffers.tileData },
          { buffer: sized.buffers.segmentData },
          sized.tileDepthView,
        ]),
    ),
    compaction: boundGroups<SizedTargets, GPUBuffer, undefined>(
      1,
      (device, pipeline, sized, shared) =>
        stageGroup(device, pipeline, [
          { buffer: shared },
          { buffer: sized.buffers.counters },
          { buffer: sized.buffers.tileData },
          { buffer: sized.buffers.segmentData },
          { buffer: sized.buffers.zBinData },
          { buffer: sized.buffers.zBinSegments },
          { buffer: sized.buffers.rasterWork },
          sized.tileDepthView,
        ]),
    ),
    raster: boundGroups<SizedTargets, GPUTextureView, GPUBuffer>(
      1,
      (device, pipeline, { buffers, outputView }, sceneDepth, shared) =>
        stageGroup(device, pipeline, [
          { buffer: shared },
          { buffer: buffers.counters },
          { buffer: buffers.zBinData },
          { buffer: buffers.zBinSegments },
          { buffer: buffers.rasterWork },
          sceneDepth,
          outputView,
        ]),
    ),
  }
}

type StageGroups = ReturnType<typeof stageGroups>

/** Every stage's group let go, with what it named (`boundGroups`'s `clear`). */
function clearStageGroups(groups: StageGroups) {
  groups.hzb.clear()
  groups.tileDepth.clear()
  groups.instanceCull.clear()
  groups.clusterCull.clear()
  groups.indirectArgs.clear()
  groups.binning.clear()
  groups.compaction.clear()
  groups.raster.clear()
}

/** The furthest depth pyramid of the scene's depth, a level at a time, then its depth per bin tile. */
function dispatchDepths(device: GPUDevice, groups: StageGroups, run: CurveRun) {
  const { pass, made, common, sceneDepth, sized, shared } = run
  const { levelBlocks } = sized
  pass.setPipeline(made.hzb)
  for (let level = 0; level < levelBlocks.length; level++) {
    const side = 2 ** (level + 1)
    pass.setBindGroup(
      0,
      groups.hzb(device, made.hzb, sized, sceneDepth, shared, levelBlocks[level]!),
    )
    pass.dispatchWorkgroups(
      ceilDiv(ceilDiv(common.resolution[0], side), 8),
      ceilDiv(ceilDiv(common.resolution[1], side), 8),
    )
  }
  pass.setPipeline(made.tileDepth)
  pass.setBindGroup(0, groups.tileDepth(device, made.tileDepth, sized, sceneDepth, shared))
  pass.dispatchWorkgroups(common.binTileRes[0], common.binTileRes[1])
}

/** The cull of the `instances` instances, then of their clusters, and the count of the visible clusters. */
function dispatchCulls(device: GPUDevice, groups: StageGroups, run: CurveRun, instances: number) {
  const { pass, made, scene, sized, shared } = run
  pass.setPipeline(made.instanceCull)
  pass.setBindGroup(0, groups.instanceCull(device, made.instanceCull, sized, scene, shared))
  pass.dispatchWorkgroups(ceilDiv(instances, RENDER_CURVE_CULL_LANES))
  pass.setPipeline(made.clusterCull)
  pass.setBindGroup(0, groups.clusterCull(device, made.clusterCull, sized, scene, shared))
  pass.dispatchWorkgroupsIndirect(sized.buffers.instanceArgs, 0)
  pass.setPipeline(made.indirectArgs)
  pass.setBindGroup(0, groups.indirectArgs(device, made.indirectArgs, sized, shared, undefined))
  pass.dispatchWorkgroups(1)
}

/** The binning of the visible clusters' segments into tiles, the compaction of each tile's segments into z bins and the raster of
 *  the z bins into the output. */
function dispatchRaster(device: GPUDevice, groups: StageGroups, run: CurveRun) {
  const { pass, made, common, sceneDepth, scene, sized, shared } = run
  pass.setPipeline(made.binning)
  pass.setBindGroup(0, groups.binning(device, made.binning, sized, scene, shared))
  pass.dispatchWorkgroups(common.numBinners)
  pass.setPipeline(made.compaction)
  pass.setBindGroup(0, groups.compaction(device, made.compaction, sized, shared, undefined))
  pass.dispatchWorkgroups(common.binTileRes[0], common.binTileRes[1])
  pass.setPipeline(made.raster)
  pass.setBindGroup(0, groups.raster(device, made.raster, sized, sceneDepth, shared))
  pass.dispatchWorkgroups(common.numRasterizers)
}

/** A view's curve raster state (`createRenderCurve`). */
export type RenderCurve = ReturnType<typeof createRenderCurve>
