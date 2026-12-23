import {
  askedKey,
  ensureSet,
  heldAnswer,
  heldFor,
  keyCopy,
} from '../../../gpu/core/heldTextures.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../../diagnostic/time/stage/passLabels.ts'
import { encodeHairNodeArgs } from '../compactionPass.ts'
import { encodeHairMaterial } from '../materialPass.ts'
import { HAIR_RASTER_DEFAULTS } from '../rasterModes.ts'
import { encodeHairTiles } from '../tilesPass.ts'
import { tellHairOnce, type HairViewGpu, type HairViewRecord } from '../viewGpu.ts'
import type { HairPrograms } from '../visibility.ts'
import {
  allocateForward,
  clearForward,
  encodeForwardColor,
  encodeForwardVisibility,
  extendForward,
  forwardPipelines,
  sendForwardParams,
  type ForwardResources,
  type Sources,
} from './forwardPass.ts'
import { blankForwardLayout, forwardLayout, type ForwardLayout } from './forwardMath.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'

/** The strands' targets and buffers the forward raster reads and writes. */
const sourcesOf = (
  gpu: HairViewGpu,
  { targets, nodes }: HairViewRecord,
  light: GPUTextureView | undefined,
): Sources => {
  const s = imageSources
  s.view = gpu.viewBlock.buffer
  s.sceneDepth = gpu.inputs.depthView!
  s.nodes = nodes
  s.targets = targets
  s.light = light
  return s
}

/** The sources of an image, written in place (`sourcesOf`): a group is kept by what they name, never by this record
 *  (`forwardBinds`). */
const imageSources = frameRecord({} as { -readonly [K in keyof Sources]: Sources[K] })

/** The one compute pass of the forward visibility. */
const VISIBILITY_PASS: GPUComputePassDescriptor = {
  label: `${HAIR_STRANDS_PASS_PREFIX}forward visibility`,
}

/** @internal The forward raster's resources for `layout` over `capacity` samples at the image's size: those held where they are for
 *  that size, those bins and tiles and that many samples — compared in place, their making not asked (`makeForward`) —, else made. */
export function forwardSetOf(
  gpu: HairViewGpu,
  device: GPUDevice,
  layout: ForwardLayout,
  capacity: number,
) {
  const held = gpu.forward,
    size = gpu.inputs.size
  const asked = FORWARD_KEY
  asked[0] = size[0]
  asked[1] = size[1]
  asked[2] = layout.numBinners
  asked[3] = layout.maxTiles
  asked[4] = capacity
  return heldFor(held, asked) ? heldAnswer(held) : makeForward(gpu, device, layout, capacity, asked)
}

/** The key the forward raster's resources are asked for: the image's width and height, the binners, the lists of tiles, then
 *  the samples. */
const FORWARD_KEY = frameRecord(askedKey(5))

/** The resources `forwardSetOf` makes. A function of its own: the closures that make them read the arguments, which would put
 *  them in a context every call made, the call that finds them held too. */
function makeForward(
  gpu: HairViewGpu,
  device: GPUDevice,
  layout: ForwardLayout,
  capacity: number,
  asked: readonly unknown[],
) {
  const size = gpu.inputs.size
  return ensureSet<
    ReturnType<typeof allocateForward>,
    ReturnType<ReturnType<typeof extendForward>>
  >(
    gpu.forward,
    device,
    {
      key: keyCopy(asked),
      what: 'the forward raster of the hair strands',
      label: `${HAIR_STRANDS_PASS_PREFIX}forward`,
    },
    (allocator) => allocateForward(allocator, layout, capacity, size),
    extendForward(layout),
  )
}

/** The forward raster's layout an image writes in place (`forwardLayout`), which the resources made for it read (`ForwardResources.layout`):
 *  numbers alone, the image's own once it wrote them. */
const imageLayout = frameRecord(blankForwardLayout())

/** @internal The forward raster's resources for this image, kept or made, with its layout and parameters of the image; none (said once) where the device refuses them. */
export function ensureForwardResources(
  device: GPUDevice,
  gpu: HairViewGpu,
  record: HairViewRecord,
  fail: (error: unknown) => void,
) {
  const { inputs } = gpu
  const layout = forwardLayout(
    inputs.size,
    inputs.raster ?? HAIR_RASTER_DEFAULTS,
    storageBufferCap(device.limits),
    imageLayout,
  )
  if (!layout) {
    tellHairOnce(
      gpu,
      'forward',
      `an image of ${inputs.size} pixels is past what the forward raster tiles`,
      fail,
    )
    return undefined
  }
  const made = forwardSetOf(gpu, device, layout, record.nodes.capacity)
  gpu.forward = made.resources
  if (!made.resources) {
    tellHairOnce(gpu, 'forward', made.why ?? 'no room for the forward raster', fail)
    return undefined
  }
  made.resources.layout = layout
  sendForwardParams(device, made.resources, inputs.size, inputs.fullCoverage, record.needed)
  return made.resources
}

/**
 * The visibility of an image drawn by the forward raster, in place of the transmittance, the samples and their compaction: the targets emptied, every
 * control point of the drawn instances a compacted sample (the cull), the segments binned, gathered and ordered by depth, the depth raster (the transmittance, the
 * depth of the nearest strand and the coverage of each pixel, which the tiles, the shadows and the temporal pass read as they read the visibility's), the tiles
 * with strands, and the material of the samples. The colour of the segments is shaded once the points are lit (`encodeHairForwardColor`). Whether it was encoded:
 * not while a program compiles or where the device refuses the resources.
 */
export function encodeHairForward(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: HairViewGpu,
  record: HairViewRecord,
  programs: HairPrograms,
  fail: (error: unknown) => void,
) {
  const pipelines = forwardPipelines(device)
  const resources = pipelines && ensureForwardResources(device, gpu, record, fail)
  if (!pipelines || !resources) return false
  const { inputs, members, drawn, imageBlock, tileRect } = gpu
  const { buffers, nodes } = record
  clearForward(encoder, resources)
  const pass = encoder.beginComputePass(VISIBILITY_PASS)
  encodeForwardVisibility(
    device,
    pass,
    pipelines,
    resources,
    sourcesOf(gpu, record, undefined),
    members,
    drawn,
    inputs.size,
  )
  encodeHairTiles(
    device,
    pass,
    programs.tiles,
    buffers.tiles,
    imageBlock.buffer,
    record.targets.transmittanceView,
    tileRect,
  )
  encodeHairNodeArgs(device, pass, programs.compact, nodes)
  // The samples are control points, not the pixels of a sorted list: no coverage is updated over them.
  materialAlone.material = programs.material.material
  encodeHairMaterial(
    device,
    pass,
    materialAlone,
    gpu.materialBinds,
    nodes,
    drawn,
    buffers.tiles,
    record.targets.nodeIndexView,
  )
  pass.end()
  return true
}

/** The material's pipeline without the coverage's (`encodeHairForward`), written in place by each image. */
const materialAlone = frameRecord({ coverage: undefined } as {
  -readonly [K in keyof MaterialPipelines]: MaterialPipelines[K]
})
type MaterialPipelines = Parameters<typeof encodeHairMaterial>[2]

/**
 * The colour raster of an image drawn by the forward raster, once the points are lit (`light` is the grid they were lit on): the segments shaded into the
 * colour texture the composition lays on the image. The colour texture, or none where the raster is not ready.
 */
export function encodeHairForwardColor(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: HairViewGpu,
  light: GPUTextureView,
): GPUTextureView | undefined {
  const { forward, record } = gpu
  const pipelines = forwardPipelines(device)
  if (!forward || !record || !pipelines) return undefined
  const sources = sourcesOf(gpu, record, light)
  encodeForwardColor(device, encoder, pipelines, forward as ForwardResources, sources)
  return forward.color
}
