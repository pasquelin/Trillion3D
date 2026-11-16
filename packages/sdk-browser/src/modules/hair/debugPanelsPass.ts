import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import {
  drawScreenPass,
  screenPassGroup,
  screenPassPipeline,
  screenPassReady,
} from '../../diagnostic/see/screenPass.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import { boundGroups } from '../../gpu/bind/boundGroups.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import {
  DEBUG_ATLAS_WGSL,
  DEBUG_ATLAS_WORDS,
  DEBUG_VOXEL_WORDS,
  debugVoxelWgsl,
} from './debugPanelsWgsl.ts'
import type { HairVoxelSet } from './voxelPass.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'

const LABEL = `${HAIR_STRANDS_PASS_PREFIX}debug panels`
const ATLAS_PASS = `${LABEL} atlas`
const VOXELS_PASS = `${LABEL} voxels`

const voxelPipelines = preparedPipelines((mipmap: boolean) =>
  oncePerDevice((device) =>
    screenPassPipeline(device, `${LABEL} voxels`, debugVoxelWgsl(mipmap), 'debugVoxelFs'),
  ),
)

/** What the view of the voxels reads: the volume, the strands' view block, the opaque depth and the settings. */
export interface DebugVoxelInputs {
  readonly set: HairVoxelSet
  readonly viewBuffer: GPUBuffer
  readonly depth: GPUTextureView
  readonly mipmap: boolean
  readonly densityScale: number
  readonly stepping: number
  readonly forcedMip: number
  readonly drawPages: boolean
  readonly drawVoxels: boolean
  readonly frame: number
  readonly jitterMode: number
}

/** Writes the voxel viewer's block (`DebugVoxels`) through `words`: the display's `size` and the settings of `inputs`. */
function writeVoxelBlock(
  device: GPUDevice,
  block: GPUBuffer,
  words: ReturnType<typeof wordViews>,
  size: readonly [number, number],
  inputs: DebugVoxelInputs,
) {
  const { f, i, u } = words
  f[0] = size[0]
  f[1] = size[1]
  f[2] = inputs.densityScale
  f[3] = inputs.stepping
  i[4] = inputs.forcedMip
  u[5] = inputs.drawPages ? 1 : 0
  u[6] = inputs.drawVoxels ? 1 : 0
  u[7] = inputs.frame & 7
  u[8] = inputs.jitterMode
  device.queue.writeBuffer(block, 0, u)
}

/** The group of the atlases' panel over its block and the two atlases, kept while they stay (`boundGroups`). */
const atlasGroups = (block: GPUBuffer) =>
  boundGroups<GPUTextureView, GPUTextureView, undefined>(1, (device, pipeline, front, layers) =>
    screenPassGroup(device, pipeline, [{ buffer: block }, front, layers]),
  )

/** The group of the voxels' panel over the volume, the strands' view block, its block and the opaque depth, kept while they stay. */
const voxelGroups = (block: GPUBuffer) =>
  boundGroups<HairVoxelSet, GPUBuffer, GPUTextureView>(1, (device, pipeline, set, view, depth) =>
    screenPassGroup(device, pipeline, [
      { buffer: set.paramsBuffer },
      { buffer: set.nodes },
      { buffer: set.pageIndex },
      { buffer: set.voxels },
      { buffer: view },
      { buffer: block },
      depth,
    ]),
  )

/**
 * THE PANELS OF THE DEBUG VIEWS DRAWN BY PIXEL over the display image: the deep shadows' atlases in two squares and the strands' count
 * through the voxels (`debugPanelsWgsl.ts`). Made when a view first shows one; the pipelines compile off the frame, their landing told
 * `gate`, the frame gate of the runtime that owns the panels (`screenPassReady`).
 */
export function createDebugPanelsGpu(device: GPUDevice, gate: LandingGate) {
  const atlas = screenPassPipeline(device, `${LABEL} atlas`, DEBUG_ATLAS_WGSL, 'debugAtlasFs')
  const atlasBlock = device.createBuffer({
    label: `${LABEL} atlas`,
    size: DEBUG_ATLAS_WORDS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const voxelBlock = device.createBuffer({
    label: `${LABEL} voxels`,
    size: DEBUG_VOXEL_WORDS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  // The blocks' words and the panel's group, written in place by each image that draws one.
  const atlasWords = new Float32Array(DEBUG_ATLAS_WORDS)
  const voxelWords = wordViews(new ArrayBuffer(DEBUG_VOXEL_WORDS * 4))
  const atlasGroup = atlasGroups(atlasBlock)
  const voxelGroup = voxelGroups(voxelBlock)
  const groups: GPUBindGroup[] = []
  return {
    /** The atlases of the front depths (`frontView`) and the layers (`layersView`, divided by `scale`) in their squares. */
    encodeAtlas(
      encoder: GPUCommandEncoder,
      target: GPUTextureView,
      atlases: { frontView: GPUTextureView; layersView: GPUTextureView },
      scale: number,
    ) {
      const pipeline = screenPassReady(device, atlas, gate)
      if (!pipeline) return
      atlasWords[0] = scale
      device.queue.writeBuffer(atlasBlock, 0, atlasWords)
      groups[0] = atlasGroup(device, pipeline, atlases.frontView, atlases.layersView, undefined)
      drawScreenPass(encoder, ATLAS_PASS, pipeline, target, groups)
    },
    /** The strands' count along each pixel's ray (`DebugVoxelInputs`), `size` the display's pixels. */
    encodeVoxels(
      encoder: GPUCommandEncoder,
      target: GPUTextureView,
      size: readonly [number, number],
      inputs: DebugVoxelInputs,
    ) {
      const pipeline = screenPassReady(device, voxelPipelines.of(inputs.mipmap)(device), gate)
      if (!pipeline) return
      writeVoxelBlock(device, voxelBlock, voxelWords, size, inputs)
      groups[0] = voxelGroup(device, pipeline, inputs.set, inputs.viewBuffer, inputs.depth)
      drawScreenPass(encoder, VOXELS_PASS, pipeline, target, groups)
    },
    /** Gives the blocks back, retired on `holder`, the device the owner holds now, with the image
     *  that may still name them; destroyed at once where it holds none (`retireOrDestroy`). */
    dispose(holder: GPUDevice | undefined) {
      retireOrDestroy(holder, atlasBlock)
      retireOrDestroy(holder, voxelBlock)
      groups.length = 0
    },
  }
}

/** The panels pass of the debug views (`createDebugPanelsGpu`). */
export type DebugPanelsGpu = ReturnType<typeof createDebugPanelsGpu>
