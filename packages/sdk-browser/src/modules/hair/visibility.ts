import { gpuCapsOf } from '../../gpu/core/gpuCaps.ts'
import {
  clearHairNodes,
  compactionPipelines,
  encodeHairCompaction,
  encodeHairNodeArgs,
} from './compactionPass.ts'
import { encodeHairDepth, encodeHairGbuffer, gbufferPipelines } from './gbufferPass.ts'
import { encodeHairMaterial, materialPipelines } from './materialPass.ts'
import { coverageMapPipelines, encodeCoverageMapping } from './coverageMapPass.ts'
import { encodeHairDeepShadows } from './deepShadowPass.ts'
import { encodeHairVoxels } from './voxelPass.ts'
import { encodeHairMsaa, msaaPipelines } from './msaaPass.ts'
import { CURVE_DRAWING_SEGMENT_BYTES } from './curveDrawing/curveDrawingMath.ts'
import type { CurveDrawingSource } from './curveDrawing/curveDrawingPass.ts'
import { encodeHairForward } from './forward/forwardVisibility.ts'
import { forwardNodeCount } from './forward/forwardMath.ts'
import { encodeHairClearSamples, encodeHairRaster, rasterPipelines } from './rasterPass.ts'
import { ensureHairBinned, sendHairBinnedParams } from './binnedRasterPass.ts'
import {
  blankRasterGeometry,
  blankRasterPlan,
  copyRasterPlan,
  HAIR_RASTER_DEFAULTS,
  hairRasterGeometry,
  hairRasterPlan,
  sameRasterPlan,
  type HairRasterPlan,
} from './rasterModes.ts'
import { storageBufferCap } from '../../session/memory/pools.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { pixelSizeAtDepth1 } from './scene.ts'
import type { MacroGroup } from './macroGroups.ts'
import { clearHairTiles, encodeHairTiles, tilePipelines } from './tilesPass.ts'
import { encodeTransmittance, transmittancePipelines } from './transmittancePass.ts'
import { writeHairInstanceBlock, writeHairViewBlock, type HairRadii } from './visibilityBlocks.ts'
import {
  HAIR_NODE_ROOM_MAX,
  HAIR_MAX_DRAWN,
  hairMeanSampleCount,
  hairMinRadiusAtDepth1,
  hairNodeCapacity,
  hairSampleCount,
  hairTileRect,
  hairUnionRect,
  type HairSampleCount,
} from './visibilityMath.ts'
import {
  ensureHairResources,
  instanceGpu,
  hairNodeRoomMost,
  tellHairOnce,
  writeHairWindows,
  type HairViewGpu,
  type HairViewRecord,
  type HairVisibilityView,
} from './viewGpu.ts'
import type { HairInstance } from './scene.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'

/** The programs of the image's passes, with what picks them. */
interface HairProgramsCommon {
  readonly samples: HairSampleCount
  readonly wide: boolean
  readonly blendable: boolean
  readonly sorted: boolean
  readonly patch: boolean
  readonly mapped: boolean
  /** What picks the compute raster's passes: a copy of the plan they were asked for (`sameRasterPlan`). */
  readonly plan: HairRasterPlan
  readonly tiles: NonNullable<ReturnType<typeof tilePipelines>>
  readonly compact: NonNullable<ReturnType<typeof compactionPipelines>>
  readonly material: NonNullable<ReturnType<typeof materialPipelines>>
}

/** What the visibility samples' images need and the forward raster does not (it has its own passes). */
interface HairProgramsSampled {
  readonly forward: false
  readonly transmit: NonNullable<ReturnType<typeof transmittancePipelines>>
  readonly gbuffer: NonNullable<ReturnType<typeof gbufferPipelines>>
  /** The count of the strands of a pixel and its map to the transmittance, with `mapped`. */
  readonly coverageMap?: NonNullable<ReturnType<typeof coverageMapPipelines>>
}

/** The programs of an image drawn by the visibility samples, with the device's rasterizer writing them (`msaa`) or a compute raster doing it
 *  (`raster`). */
type HairSampledPrograms = HairProgramsCommon &
  HairProgramsSampled &
  (
    | { readonly hardware: true; readonly msaa: NonNullable<ReturnType<typeof msaaPipelines>> }
    | { readonly hardware: false; readonly raster: NonNullable<ReturnType<typeof rasterPipelines>> }
  )

/** The programs: those of the visibility samples, or of the forward raster, which compiles and holds none of the raster's, the transmittance's,
 *  the surfaces' or the coverage map's. */
export type HairPrograms =
  HairSampledPrograms | (HairProgramsCommon & { readonly forward: true; readonly hardware: false })

/** Whether the programs `held` are those the image picks: its mode, samples, sort, patch, map and
 *  raster plan, and the device's caps. */
function picked(
  held: HairPrograms,
  forward: boolean,
  samples: HairSampleCount,
  wide: boolean,
  blendable: boolean,
  sorted: boolean,
  patch: boolean,
  mapped: boolean,
  plan: HairRasterPlan,
  hardware: boolean,
) {
  return (
    held.forward === forward &&
    held.samples === samples &&
    held.wide === wide &&
    held.blendable === blendable &&
    held.sorted === sorted &&
    held.patch === patch &&
    held.mapped === mapped &&
    sameRasterPlan(held.plan, plan) &&
    held.hardware === hardware
  )
}

/** The programs for the image, none while one compiles. They are asked together (the frame is held
 *  until all are there) and then kept until what picks them moves: nothing is asked of the pipelines'
 *  tables, nor built, in an image that finds them kept. `patch`, the surfaces are handed to be
 *  patched under the strands. */
function programsFor(
  device: GPUDevice,
  gpu: HairViewGpu,
  samples: HairSampleCount,
  sorted: boolean,
  patch: boolean,
  hardware: boolean,
  mapped: boolean,
  forward: boolean,
  plan: HairRasterPlan,
): HairPrograms | undefined {
  const caps = gpuCapsOf(device)
  const wide = caps.wideAtomics,
    blendable = caps.float32Blendable
  const held = gpu.programs
  if (
    held &&
    picked(held, forward, samples, wide, blendable, sorted, patch, mapped, plan, hardware)
  )
    return held
  const tiles = tilePipelines(device)
  const compact = compactionPipelines(device, samples, wide)
  const material = materialPipelines(device, sorted)
  // The sampled mode's programs are asked in the same image as those every mode shares: the first
  // image compiles them all at once, and the one that finds them compiled draws.
  const transmit = forward ? undefined : transmittancePipelines(device, blendable)
  const raster = forward || hardware ? undefined : rasterPipelines(device, samples, wide, plan)
  const msaa = hardware ? msaaPipelines(device, samples, wide) : undefined
  const gbuffer = forward ? undefined : gbufferPipelines(device, patch)
  const coverageMap = mapped ? coverageMapPipelines(device) : undefined
  if (!tiles || !compact || !material) return undefined
  const common = {
    samples,
    wide,
    blendable,
    sorted,
    patch,
    mapped,
    plan: copyRasterPlan(plan),
    tiles,
    compact,
    material,
  }
  if (forward) return (gpu.programs = { ...common, forward: true, hardware: false })
  if (!transmit || !gbuffer || (mapped && !coverageMap)) return undefined
  const sampled = { ...common, forward: false as const, transmit, gbuffer, coverageMap }
  if (msaa) return (gpu.programs = { ...sampled, hardware: true, msaa })
  if (raster) return (gpu.programs = { ...sampled, hardware: false, raster })
  return undefined
}

/** The compute raster's plan an image writes in place (`hairRasterPlan`): the programs it picks keep a copy of their own, and
 *  the raster held with them reads this one, which stands as they were asked while they are kept. */
const imagePlan = frameRecord(blankRasterPlan())

/** The compute raster's geometry an image writes in place (`hairRasterGeometry`), which the raster's resources made for it read
 *  (`HairBinned.geometry`): numbers alone, the image's own once it wrote them. */
const rasterGeometry = frameRecord(blankRasterGeometry())

/** The resources of the compute raster for this image, kept or made, with the image's parameters written; none where the device refuses them
 *  (`fail` is told once). The instance of most points is found by index, where a reduce made its callback at each image. */
function ensureRasterBinned(
  device: GPUDevice,
  gpu: HairViewGpu,
  plan: HairRasterPlan,
  fail: (error: unknown) => void,
) {
  const { inputs, members } = gpu
  let points = 0
  for (let k = 0; k < members.length; k++) points = Math.max(points, members[k]!.group.pointCount)
  const geometry = hairRasterGeometry(
    inputs.raster ?? HAIR_RASTER_DEFAULTS,
    plan,
    inputs.size,
    points,
    storageBufferCap(device.limits),
    rasterGeometry,
  )
  const { resources, why } = ensureHairBinned(gpu.binned, device, geometry, plan)
  gpu.binned = resources
  if (!resources) tellHairOnce(gpu, 'raster', why ?? 'no room for the raster', fail)
  else sendHairBinnedParams(device, resources, plan, inputs.size)
  return resources
}

/** Lists in `gpu.members` the instances the macro groups hold that the view sees, each with the rank of its macro group
 *  (`gpu.macroGroups`), the first `HAIR_MAX_DRAWN` alone, and their rectangle; whether a pixel may hold a strand. */
function drawnMembers(
  gpu: HairViewGpu,
  macroGroups: readonly MacroGroup<HairInstance>[],
  fail: (error: unknown) => void,
) {
  const { inputs, members, rect } = gpu
  hairUnionRect(rect, macroGroups)
  // Both written in place, cut to their count: emptied by `length = 0`, each gave its store back
  // and the next write made one, at each image.
  let n = 0
  for (let rank = 0; rank < macroGroups.length; rank++) {
    const grouped = macroGroups[rank]!.members
    for (let k = 0; k < grouped.length; k++) {
      members[n] = grouped[k]
      gpu.macroGroups[n++] = rank
    }
  }
  if (members.length !== n) members.length = gpu.macroGroups.length = n
  if (!inputs.depthView || !members.length || (rect[2] - rect[0]) * (rect[3] - rect[1]) <= 0)
    return false
  if (members.length > HAIR_MAX_DRAWN) {
    tellHairOnce(
      gpu,
      'instances',
      `${members.length} instances are visible, past the ${HAIR_MAX_DRAWN} a sample names: those past them are not drawn`,
      fail,
    )
    members.length = gpu.macroGroups.length = HAIR_MAX_DRAWN
  }
  return true
}

/** @internal Why an image has no room for every sample it asks, `most` at the most: past what a pixel's descriptor names where that is the
 *  bound, past one binding of the device below it. */
export function hairRoomRefusal(most: number, forward: boolean) {
  const bound =
    most === HAIR_NODE_ROOM_MAX
      ? `the ${most} samples a pixel's descriptor names`
      : `the ${most} samples one binding of the device holds`
  return forward
    ? `the instances drawn hold more control points than ${bound}: the pieces of strands past them are not drawn`
    : `the image asks room for more than ${bound}: the pixels past them hold none`
}

/**
 * Takes what an image of the strands needs, or nothing: the instances drawn (those the macro groups
 * hold that the view sees, each with the rank of its macro group, the first `HAIR_MAX_DRAWN` alone),
 * every program (all are asked at once, the frame is held until they are all there), and the
 * resources, made when the image asks for more than they hold, as their record. None when no pixel
 * holds a strand, a program is still compiling, a group's tangents are not written, or the device
 * cannot hold the buffers (`fail` is told once for a size).
 *
 * Two bounds are told once to `fail` and held: the instances past the materials a sample's identifier
 * names (`HAIR_MAX_DRAWN`) are not drawn, and the compacted samples past the ranks a pixel's descriptor
 * names or past one binding of the device (`hairNodeRoomMost`) are not placed (the pixels whose lists find no room hold none), so that
 * neither wraps onto another's.
 */
function acquire(
  device: GPUDevice,
  gpu: HairViewGpu,
  macroGroups: readonly MacroGroup<HairInstance>[],
  fail: (error: unknown) => void,
) {
  const { inputs, members, rect } = gpu
  const { size } = inputs
  if (!drawnMembers(gpu, macroGroups, fail)) return undefined
  // The forward raster keeps no sample a pixel (the least count holds the unused bands) and has a sample for each control point.
  const forward = !!inputs.forwardRaster
  const samples = forward ? 2 : hairSampleCount(inputs.samplesPerPixel)
  const plan = hairRasterPlan(inputs.raster ?? HAIR_RASTER_DEFAULTS, imagePlan)
  const mean = hairMeanSampleCount(samples, inputs.meanSamplesPerPixel)
  const programs = programsFor(
    device,
    gpu,
    samples,
    inputs.sortByDepth,
    !!inputs.surfaces,
    !!inputs.hardwareRaster && !forward,
    !!inputs.coverageMapping && !forward,
    forward,
    plan,
  )
  if (!programs) return undefined
  if (
    !programs.forward &&
    !programs.hardware &&
    !ensureRasterBinned(device, gpu, programs.raster.plan, fail)
  )
    return undefined
  for (const member of members) if (!member.group.tangentsWritten) return undefined
  const asked = forward ? forwardNodeCount(members) : hairNodeCapacity(rect, mean)
  const most = hairNodeRoomMost(device.limits)
  if (asked > most) tellHairOnce(gpu, 'room', hairRoomRefusal(most, forward), fail)
  const demand = imageDemand
  demand.size = size
  demand.allocated = inputs.allocated
  demand.samples = samples
  demand.blendable = programs.blendable
  demand.hardware = programs.hardware
  demand.mapped = programs.mapped
  demand.forward = programs.forward
  demand.needed = Math.min(asked, most)
  return ensureHairResources(device, gpu, demand, fail)
}

/** What an image asks of the strands' resources (`acquire`), written in place by each. */
const imageDemand = frameRecord({} as { -readonly [K in keyof ImageDemand]: ImageDemand[K] })
type ImageDemand = Parameters<typeof ensureHairResources>[2]

/** The least radii of a strand, for the image: written in place each image. */
const radii: [number, number, number, number] = [0, 0, 0, 0]

/** The view's block: the strands never thinner than the samples of a pixel can find, over the view-projection with the image's jitter. */
function writeViewBlock(gpu: HairViewGpu, record: HairViewRecord) {
  const { inputs } = gpu
  const { camera, size } = inputs
  const { samples } = record
  const pixelSize = pixelSizeAtDepth1(
    camera.projection,
    camera.perspective,
    inputs.pixelSize[0],
    inputs.pixelSize[1],
  )
  radii[0] = hairMinRadiusAtDepth1(pixelSize, samples, inputs.rasterizationScale)
  radii[1] = hairMinRadiusAtDepth1(pixelSize, 1, inputs.rasterizationScale)
  radii[2] = hairMinRadiusAtDepth1(pixelSize, samples, inputs.stableRasterizationScale)
  radii[3] = hairMinRadiusAtDepth1(pixelSize, 1, inputs.stableRasterizationScale)
  writeHairViewBlock(
    gpu.viewBlock.words,
    inputs.viewProjection,
    inputs.inverseViewProjection,
    inputs.forward,
    camera.perspective === 0,
    radii as HairRadii,
    size[0],
    size[1],
    inputs.sortByDepth,
    !!inputs.forwardRaster,
  )
  gpu.viewBlock.send()
}

/** The image's block. */
function writeImageBlock(gpu: HairViewGpu, record: HairViewRecord) {
  const { inputs, imageBlock, tileRect } = gpu
  const { size } = inputs
  const { needed, buffers } = record
  const { u, f } = imageBlock.words
  u[0] = size[0]
  u[1] = size[1]
  u[2] = tileRect[0]
  u[3] = tileRect[1]
  u[4] = buffers.tiles.capacity
  f[5] = inputs.fullCoverage
  u[6] = needed
  u[7] = inputs.sortByDepth ? 1 : 0
  u[8] = inputs.emissionLayer
  u[9] = inputs.hardwareRaster && !inputs.forwardRaster ? 1 : 0
  imageBlock.send()
}

/** Each drawn instance's block. */
function writeInstanceBlocks(device: GPUDevice, gpu: HairViewGpu) {
  const { inputs } = gpu
  const { drawn, members } = gpu
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  if (drawn.length !== members.length) drawn.length = members.length
  for (let material = 0; material < members.length; material++) {
    const instance = members[material]!
    const held = instanceGpu(device, gpu, instance)
    writeHairInstanceBlock(
      held.block.words,
      instance,
      inputs.camera.eye,
      material,
      gpu.macroGroups[material]!,
      inputs.flags,
    )
    held.block.send()
    drawn[material] = held.drawn
  }
}

/** The instances the voxels and the deep shadows are made of: the drawn ones, and those only their shadow is cast by, each group's apart. */
function writeGroupInstances(
  device: GPUDevice,
  gpu: HairViewGpu,
  macroGroups: readonly MacroGroup<HairInstance>[],
) {
  const { inputs, drawn, members } = gpu
  const { camera } = inputs
  const { voxelDrawn, groupInstances } = gpu
  // Every list written in place, each group's counted (`groupCounts`), and cut to its count:
  // emptied by `length = 0`, each gave its store back and the next write made one, at each image.
  const made = !!inputs.surfaces && !!(inputs.voxel || inputs.deepShadow)
  let voxels = 0
  if (made) {
    for (let rank = 0; rank < macroGroups.length; rank++) {
      const list = (groupInstances[rank] ??= []),
        shadowMembers = macroGroups[rank]!.shadowMembers
      let n = 0
      for (let k = 0; k < shadowMembers.length; k++) {
        const instance = shadowMembers[k]!
        const held = instanceGpu(device, gpu, instance)
        writeHairInstanceBlock(held.block.words, instance, camera.eye, 0, rank, inputs.flags)
        held.block.send()
        list[n++] = held.drawn
        if (instance.supportsVoxelization) voxelDrawn[voxels++] = held.drawn
      }
      groupCounts[rank] = n
    }
    for (let material = 0; material < members.length; material++) {
      const rank = gpu.macroGroups[material]!
      groupInstances[rank]![groupCounts[rank]!++] = drawn[material]!
      if (members[material]!.supportsVoxelization) voxelDrawn[voxels++] = drawn[material]!
    }
  }
  if (voxelDrawn.length !== voxels) voxelDrawn.length = voxels
  for (let rank = 0; rank < groupInstances.length; rank++) {
    const list = groupInstances[rank]!,
      count = made && rank < macroGroups.length ? groupCounts[rank]! : 0
    if (list.length !== count) list.length = count
  }
}

/** How many instances each group's list holds as `writeGroupInstances` writes it. */
const groupCounts: number[] = []

/**
 * Writes the blocks of the image, only the words that changed: the view's (strands never thinner than
 * the samples of a pixel can find, which the transmittance — one sample a pixel — and the visibility —
 * its count — see differently, each at the width of a groom drawn stable too, over the view-projection
 * with the image's jitter, the eye at the origin, and its inverse), the image's, each instance's and
 * each band's window.
 */
function writeBlocks(
  device: GPUDevice,
  gpu: HairViewGpu,
  record: HairViewRecord,
  macroGroups: readonly MacroGroup<HairInstance>[],
) {
  writeViewBlock(gpu, record)
  writeImageBlock(gpu, record)
  writeInstanceBlocks(device, gpu)
  writeHairWindows(device, record.buffers, gpu.inputs.size[0], gpu.inputs.size[1])
  writeGroupInstances(device, gpu, macroGroups)
}

/** The volumes the light is traced through once the strands are lit: the voxels, and the deep shadows of the lights that draw one. */
function encodeVolumes(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: HairViewGpu,
  macroGroups: readonly MacroGroup<HairInstance>[],
  depthView: GPUTextureView,
  fail: (error: unknown) => void,
) {
  const { inputs } = gpu
  // The strands are summed into the voxel volume the light is traced through once they are lit (the
  // surfaces are handed to the lighting); else no volume is held.
  if (inputs.voxel && inputs.surfaces) {
    const frame = voxelFrame
    frame.settings = inputs.voxel
    frame.macroGroups = macroGroups
    frame.bounds = gpu.bounds
    frame.eye = inputs.camera.eye
    frame.instances = gpu.voxelDrawn
    frame.viewBuffer = gpu.viewBlock.buffer
    frame.depthView = depthView
    frame.fail = fail
    encodeHairVoxels(device, encoder, gpu.voxel, frame)
  } else gpu.voxel.dispose()
  // The lights that draw a deep shadow draw it, once the strands are lit.
  gpu.deepShadows = undefined
  if (inputs.deepShadow && inputs.surfaces) {
    const frame = deepShadowFrame
    frame.settings = inputs.deepShadow.settings
    frame.lights = inputs.deepShadow.lights
    frame.macroGroups = macroGroups
    frame.groupInstances = gpu.groupInstances
    frame.bounds = gpu.bounds
    frame.viewBuffer = gpu.viewBlock.buffer
    frame.renderSize = inputs.size
    frame.fail = fail
    gpu.deepShadows = encodeHairDeepShadows(device, encoder, gpu.deepShadow, frame)
  }
  if (!gpu.deepShadows) gpu.deepShadow.dispose()
}

/** What the voxelization and the deep shadows read of the image (`encodeVolumes`), written in place by each. */
const voxelFrame = frameRecord({} as { -readonly [K in keyof VoxelFrame]: VoxelFrame[K] })
type VoxelFrame = Parameters<typeof encodeHairVoxels>[3]
const deepShadowFrame = frameRecord({} as { -readonly [K in keyof DeepFrame]: DeepFrame[K] })
type DeepFrame = Parameters<typeof encodeHairDeepShadows>[3]

/** The material of the compacted samples and the surfaces' buffers they write, in the open compute pass. */
function encodeShading(
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  gpu: HairViewGpu,
  { targets, buffers, nodes }: HairViewRecord,
  programs: HairSampledPrograms,
) {
  const { inputs, drawn } = gpu
  const { tiles } = buffers
  encodeHairNodeArgs(device, pass, programs.compact, nodes)
  encodeHairMaterial(
    device,
    pass,
    programs.material,
    gpu.materialBinds,
    nodes,
    drawn,
    tiles,
    targets.nodeIndexView,
  )
  encodeHairGbuffer(
    device,
    pass,
    programs.gbuffer,
    gpu.gbufferBinds,
    tiles,
    nodes,
    targets,
    inputs.surfaces,
  )
}

/** The visibility samples drawn: by the device's rasterizer, in passes of its own between two compute passes (the second returned), or by the compute raster in the open pass. */
function encodeVisibilitySamples(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: HairViewGpu,
  { targets, buffers }: HairViewRecord,
  programs: HairSampledPrograms,
  pass: GPUComputePassEncoder,
) {
  const { inputs, imageBlock, drawn, rect } = gpu
  const depthView = inputs.depthView!
  if (!programs.hardware) {
    encodeHairRaster(device, pass, programs.raster, buffers.raster, depthView, drawn, gpu.binned!)
    return pass
  }
  pass.end()
  const frame = msaaFrame
  frame.viewBuffer = gpu.viewBlock.buffer
  frame.depthView = depthView
  frame.image = imageBlock.buffer
  frame.size = inputs.size
  frame.rect = rect
  encodeHairMsaa(
    device,
    encoder,
    programs.msaa,
    targets.msaa!,
    frame,
    drawn,
    buffers.tiles,
    buffers.bands,
    buffers.raster.count,
  )
  return encoder.beginComputePass(VISIBILITY_PASS)
}

/** The visibility's compute passes (`encodeSamples`). */
const VISIBILITY_PASS: GPUComputePassDescriptor = { label: `${HAIR_STRANDS_PASS_PREFIX}visibility` }

/** What the hardware raster reads of the image (`encodeHairMsaa`), written in place by each image. */
const msaaFrame = frameRecord({} as { -readonly [K in keyof MsaaFrame]: MsaaFrame[K] })
type MsaaFrame = Parameters<typeof encodeHairMsaa>[4]

/** The tiles the strands touch, the clear of their samples, the visibility samples, their compaction, their material and the depth of the nearest strand of each pixel, in compute passes. */
function encodeSamples(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: HairViewGpu,
  record: HairViewRecord,
  programs: HairSampledPrograms,
) {
  const { inputs, tileRect, imageBlock } = gpu
  const depthView = inputs.depthView!
  const { targets, buffers, nodes } = record
  const { tiles } = buffers
  let pass = encoder.beginComputePass(VISIBILITY_PASS)
  encodeHairTiles(
    device,
    pass,
    programs.tiles,
    tiles,
    imageBlock.buffer,
    targets.transmittanceView,
    tileRect,
  )
  encodeHairClearSamples(
    device,
    pass,
    (programs.hardware ? programs.msaa : programs.raster).clear,
    buffers.raster,
    imageBlock.buffer,
    tiles,
  )
  pass = encodeVisibilitySamples(device, encoder, gpu, record, programs, pass)
  for (let k = 0; k < buffers.raster.count; k++) {
    const band = buffers.bands[k]!
    encodeHairCompaction(
      pass,
      programs.compact,
      band.compact(device, programs.compact.compact, record.compaction, band, nodes, depthView),
      tiles,
    )
  }
  encodeShading(device, pass, gpu, record, programs)
  pass.end()
}

/** The transmittance of the ribbons, the coverage count of the pixels, then the samples, their compaction and their material. */
function encodeSampledVisibility(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: HairViewGpu,
  record: HairViewRecord,
  programs: HairSampledPrograms,
) {
  const { inputs, rect, tileRect, imageBlock, drawn } = gpu
  const depthView = inputs.depthView!
  const { targets } = record
  const frame = coverageFrame
  frame.viewBuffer = gpu.viewBlock.buffer
  frame.depthView = depthView
  frame.image = imageBlock.buffer
  frame.transmittance = targets.transmittanceView
  frame.size = inputs.size
  frame.rect = rect
  frame.tiles = tileRect
  // The transmittance reads the same image as the coverage, its view of the transmittance aside.
  encodeTransmittance(device, encoder, programs.transmit, targets, frame, drawn)
  if (programs.coverageMap && targets.counts)
    encodeCoverageMapping(
      device,
      encoder,
      programs.coverageMap,
      targets.mapBinds,
      targets.counts,
      frame,
      drawn,
    )
  encodeSamples(device, encoder, gpu, record, programs)
}

/** What the transmittance and the coverage mapping read of the image (`encodeSampledVisibility`), written in place by each. */
const coverageFrame = frameRecord({} as { -readonly [K in keyof CoverageFrame]: CoverageFrame[K] })
type CoverageFrame = Parameters<typeof encodeCoverageMapping>[5]

/** The curve raster, which reads the scene's depth before the strands write theirs: in every mode, it is the scene's, not the strands'. */
function encodeCurveRaster(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: HairViewGpu,
  depthView: GPUTextureView,
) {
  const { inputs, curveDrawing } = gpu
  if (!inputs.curveDrawing) return curveDrawing.release()
  const common = curveDrawing.common(
    inputs.size[0],
    inputs.size[1],
    inputs.curveDrawing.binners,
    inputs.curveDrawing.rasterizers,
    inputs.curveDrawing.minCoverage,
    storageBufferCap(device.limits) / CURVE_DRAWING_SEGMENT_BYTES,
  )
  curveSource.scene = gpu.scene
  curveSource.viewProjection = inputs.viewProjection
  curveSource.projection = inputs.camera.projection
  curveSource.perspective = inputs.camera.perspective !== 0
  curveSource.eye = inputs.camera.eye
  curveDrawing.encode(encoder, common, depthView, curveSource)
}

/** What an image of the curve raster reads of the view (`encodeCurveRaster`), written in place by each image. */
const curveSource = frameRecord({ perspective: false } as {
  -readonly [K in keyof CurveDrawingSource]: CurveDrawingSource[K]
})

/** The depths the sampled strands leave the image: the scene's, theirs where they cover a surface wholly (told in `gpu.depthRect`), and
 *  the marked depth where it is asked. */
function encodeSampledDepths(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: HairViewGpu,
  { targets, buffers, nodes }: HairViewRecord,
  programs: HairSampledPrograms,
) {
  const { inputs } = gpu
  const { tiles } = buffers
  if (programs.gbuffer.depth) {
    // The surfaces the strands cover wholly were emptied: their depth becomes the strands'.
    gpu.depthPass.depthStencilAttachment.view = inputs.depthView!
    gpu.depthRect = gpu.rect
    const depth = encoder.beginRenderPass(gpu.depthPass)
    encodeHairDepth(
      device,
      depth,
      programs.gbuffer.depth,
      gpu.gbufferBinds,
      tiles,
      nodes,
      targets,
      inputs.size,
    )
    depth.end()
  }
  if (inputs.markedDepthCoverage !== undefined)
    gpu.markedDepth.encode(
      device,
      encoder,
      tiles,
      nodes,
      targets,
      inputs.size,
      inputs.markedDepthCoverage,
    )
  else gpu.markedDepth.release()
}

/**
 * Encodes the strands' visibility of an image on `encoder`, after their bounds (`encodeHairScene`)
 * and the surfaces' depth: the transmittance of the ribbons over the opaque depth, then in one compute
 * pass the tiles it touches, the clear of the samples of those tiles, the visibility samples a compute
 * raster writes, their compaction, their material and the depth of the nearest strand of each pixel.
 * Where the surfaces are handed (`inputs.surfaces`, which the lighting of the strands hands: the
 * surfaces they cover wholly are theirs to light), the same walk empties those surfaces, and a pass
 * after writes their depth. `macroGroups` are the view's; the instances they draw are the material of
 * their identifiers, by their rank. Returns the strands of the image (also kept in `gpu.visible`), or
 * none when there is nothing to show — no strand on a pixel, a program still compiling (the frame is
 * held for it), or buffers the device cannot hold (`fail` is told once for a size).
 */
export function encodeHairVisibility(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: HairViewGpu,
  macroGroups: readonly MacroGroup<HairInstance>[],
  fail: (error: unknown) => void,
): HairVisibilityView | undefined {
  gpu.visible = gpu.depthRect = undefined
  // The curve raster is the scene's, not the strands': it runs whatever they show, and reads the scene's depth before they write theirs.
  if (gpu.inputs.depthView) encodeCurveRaster(device, encoder, gpu, gpu.inputs.depthView)
  const record = acquire(device, gpu, macroGroups, fail)
  if (!record) return undefined
  const programs = gpu.programs!
  const { inputs, rect, tileRect } = gpu
  const depthView = inputs.depthView!
  const { buffers, nodes } = record
  const { tiles } = buffers
  hairTileRect(tileRect, rect)
  writeBlocks(device, gpu, record, macroGroups)
  encodeVolumes(device, encoder, gpu, macroGroups, depthView, fail)
  // What the passes fill starts empty: the counters first, outside any pass; the samples are emptied
  // where the tiles say they will be read.
  clearHairTiles(encoder, tiles)
  clearHairNodes(encoder, nodes)
  if (programs.forward) {
    if (!encodeHairForward(device, encoder, gpu, record, programs, fail)) return undefined
    // The forward raster patches no surface, and writes no per-pixel descriptor the marked depth reads: no strand renders marked depth in its image.
    gpu.markedDepth.release()
  } else {
    encodeSampledVisibility(device, encoder, gpu, record, programs)
    encodeSampledDepths(device, encoder, gpu, record, programs)
  }
  gpu.visible = record.view
  return record.view
}
