/**
 * THE SAMPLED LIGHTING OF THE HAIR STRANDS IN THE FRAME (`hairWgsl.ts`): the draws of the lights of each strand sample and the transmittance of the strands toward them, made before the strands are lit
 * (`modules/hair/lighting.ts`), which reads them in place of the walk of the cell's lights.
 */
import {
  computeBufferEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../gpu/core/computeBindings.ts'
import { startedComputeProgram } from '../../gpu/core/computeStages.ts'
import { programSwapped } from '../../lighting/deferred/compileLedger.ts'
import {
  createProgramGroups,
  heldProgramGroup,
  keptProgramGroup,
  type ProgramGroups,
} from '../../gpu/bind/programGroups.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../diagnostic/time/stage/passLabels.ts'
import {
  hairNodeRoom,
  tellHairOnce,
  type HairNodes,
  type HairViewGpu,
  type HairVoxelSet,
  type HairVoxelSettings,
  strandNodeEntries,
  voxelSetResources,
} from '../hair/view/engine.ts'
import { hairDrawStride, hairDrawsFitting } from '../hair/visibility/engine.ts'
import { storageBufferCap } from '../../session/memory/pools.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { noiseFrame } from '../../frame/render/noiseFrame.ts'
import { directTiles } from '../../frame/render/directTiles.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { wordViews } from '../../gpu/core/wordViews.ts'
import { followSampledLights } from './sampledRead.ts'
import type { SampledHair } from './sampledOutputs.ts'
import {
  sampledDownsampleFactor,
  sampledMinSampleWeightEstimate,
  sampledSamplesForInput,
} from '../../lighting/lightSampling/parameters.ts'
import {
  HAIR_MASK_ENTRY,
  HAIR_PARAMS_WORDS,
  HAIR_SAMPLED_BINDING as B,
  HAIR_SAMPLE_ENTRY,
  hairMaskWgsl,
  hairSampleWgsl,
} from './hairWgsl.ts'
import { directLightResources } from '../../frame/prepare/contractLight.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'

const ro = (binding: number) => computeBufferEntry(binding, 'read-only-storage')

interface DeviceHair {
  sample: ReturnType<typeof startedComputeProgram>
  masks: Map<boolean, ReturnType<typeof startedComputeProgram>>
  params: GPUBuffer
  draws?: GPUBuffer
  capacity: number
}
const devices = new WeakMap<GPUDevice, DeviceHair>()

function deviceOf(rt: WebgpuPagesRuntime, device: GPUDevice): DeviceHair {
  let held = devices.get(device)
  if (held) return held
  const failed = (error: unknown) =>
    rt.diag.diagnosticFailure('sampled-lights-program-failed', error)
  held = {
    sample: startedComputeProgram(
      device,
      failed,
      `${HAIR_STRANDS_PASS_PREFIX}sampled draws`,
      [
        ...strandNodeEntries(B),
        computeBufferEntry(B.draws, 'storage'),
        computeUniformEntry(B.view),
        computeUniformEntry(B.params),
        ro(B.lights),
        ro(B.tiles),
      ],
      hairSampleWgsl(),
      HAIR_SAMPLE_ENTRY,
    ),
    masks: new Map(),
    params: uniformBuffer(
      device,
      `${HAIR_STRANDS_PASS_PREFIX}sampled params`,
      HAIR_PARAMS_WORDS * 4,
    ),
    capacity: 0,
  }
  devices.set(device, held)
  return held
}

const maskStage = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  held: DeviceHair,
  mipmap: boolean,
) => {
  let made = held.masks.get(mipmap)
  if (!made) {
    const failed = (error: unknown) =>
      rt.diag.diagnosticFailure('sampled-lights-program-failed', error)
    held.masks.set(
      mipmap,
      (made = startedComputeProgram(
        device,
        failed,
        `${HAIR_STRANDS_PASS_PREFIX}sampled masks`,
        [
          computeUniformEntry(0),
          ro(1),
          ro(2),
          ro(3),
          ro(B.nodeCoord),
          ro(B.nodeData),
          ro(B.nodeCounter),
          computeBufferEntry(B.draws, 'storage'),
          computeUniformEntry(B.view),
          computeUniformEntry(B.params),
          ro(B.lights),
        ],
        hairMaskWgsl(mipmap),
        HAIR_MASK_ENTRY,
      )),
    )
  }
  return made
}

/** Whether the strands are lit by the sampled lighting this image: it is on with the strands among its inputs, and its passes are compiled,
 *  each swapped in while it is not (`programSwapped`): asked for the session's first image, which waits for them, started after it, no frame
 *  held — the strands walk the cell's lights meanwhile —, a page's read waiting for them and their landing drawing a view at rest again. */
export function sampledHairReady(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  voxel: HairVoxelSettings | undefined,
) {
  const values = followSampledLights(rt)
  if (!values.sampledLights || !values.sampledLightsHairStrands) return false
  const held = deviceOf(rt, device)
  const masks = voxel ? maskStage(rt, device, held, voxel.mipTraversal) : undefined
  const { gate } = rt.run,
    sampled = programSwapped(device, held.sample.pipeline, gate)
  return (!masks || programSwapped(device, masks.pipeline, gate)) && sampled
}

/** The buffer of draws, grown where the samples of the strands outgrow it (the one it replaces retired). */
function ensureDraws(device: GPUDevice, held: ReturnType<typeof deviceOf>, words: number) {
  if (!held.draws || held.capacity < words) {
    if (held.draws) retire(device, held.draws)
    held.draws = device.createBuffer({
      label: `${HAIR_STRANDS_PASS_PREFIX}sampled draws`,
      size: words * 4,
      usage: GPUBufferUsage.STORAGE,
    })
    held.capacity = words
  }
  return held.draws
}

/** The draws of each of `room` samples: the setting's, or as many as let them all fit one binding of the device — fewer lights
 *  drawn a sample, each weighed by the draws taken, never a sample less —, said once by the view (`tellHairOnce`). */
function drawsOf(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  view: Pick<HairViewGpu, 'told'>,
  values: ReturnType<typeof followSampledLights>,
  room: number,
) {
  const samples = sampledSamplesForInput(values, 'hair')
  const asked = samples[0] * samples[1]
  const limit = storageBufferCap(device.limits)
  const count = hairDrawsFitting(asked, room, limit)
  if (count < asked) tellDraws(rt, view, count, asked, limit)
  return count
}

/** Says once that the samples draw `count` lights each, not `asked`. A function of its own: its closure reads the arguments, which
 *  would put them in a context every image made. */
function tellDraws(
  rt: WebgpuPagesRuntime,
  view: Pick<HairViewGpu, 'told'>,
  count: number,
  asked: number,
  limit: number,
) {
  tellHairOnce(
    view,
    'draws',
    `the samples draw ${count} lights each, not ${asked}: more exceed the device's ${limit} bytes of one binding`,
    (error) => rt.diag.diagnosticFailure('sampled-lights-hair-draws', error),
  )
}

/** The sampling's uniform of an image: the eye, the noise, the fibre's components, the downsample, the tiles, the weights and the transmittance's settings. */
function hairParams(
  rt: WebgpuPagesRuntime,
  values: ReturnType<typeof followSampledLights>,
  count: number,
  tiles: ReturnType<typeof directTiles>,
  eye: ArrayLike<number>,
  voxels: { settings: HairVoxelSettings } | undefined,
  components: number,
) {
  const { f, u } = paramWords
  f[0] = eye[0]!
  f[1] = eye[1]!
  f[2] = eye[2]!
  f[3] = 1
  const down = sampledDownsampleFactor(values, 'hair')
  u[4] = noiseFrame(rt) >>> 0
  u[5] = count
  u[6] = (values.sampledLightsDirectional ? 1 : 0) | (components << 1)
  u[7] = down[0] | (down[1] << 4)
  u[8] = tiles[1]!
  u[9] = tiles[2]!
  f[10] = sampledMinSampleWeightEstimate(values)
  f[11] = values.sampledLightsMinSampleWeight
  f[12] = voxels?.settings.densityScaleTransmittance ?? 0
  f[13] = voxels?.settings.depthBiasScaleTransmittance ?? 0
  f[14] = voxels?.settings.steppingScaleTransmittance ?? 0
  f[15] = preExposureOf(rt).now
  return PARAM_WORDS
}

/** The sampling's uniform words, written again at each image (`hairParams`): one image's draws are written before the next. */
const PARAM_WORDS = new ArrayBuffer(HAIR_PARAMS_WORDS * 4),
  paramWords = wordViews(PARAM_WORDS)

/** What a runtime keeps of its strands' draws: the groups of the sampling and of the masks, kept
 *  while what they bind holds, and the answer of its last draw, written in place. The runtime's own,
 *  so a closed session's buffers go with it. */
interface HeldHair {
  readonly sample: ProgramGroups
  readonly mask: ProgramGroups
  readonly drawn: { draws: GPUBuffer; word: number }
}
const heldHair = new WeakMap<WebgpuPagesRuntime, HeldHair>()

function heldHairOf(rt: WebgpuPagesRuntime): HeldHair {
  let held = heldHair.get(rt)
  if (!held)
    heldHair.set(
      rt,
      (held = {
        sample: createProgramGroups(),
        mask: createProgramGroups(),
        drawn: { draws: undefined as unknown as GPUBuffer, word: 0 },
      }),
    )
  return held
}

/** What `rt` kept of its strands' draws forgotten — its groups and its last draw's buffer —: the
 *  module's stop (`releaseSampledLights`). Whether it held it. */
export const forgetSampledHair = (rt: WebgpuPagesRuntime) => heldHair.delete(rt)

/** The bind group of the pass that masks the draws by the strands' voxels, on `layout`: the voxels, the nodes, the draws, the view, the uniform and the lights, bound in order — named in place, its entries listed only where it is made. */
function maskGroup(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  groups: ProgramGroups,
  set: HairVoxelSet,
  nodes: HairNodes,
  draws: GPUBuffer,
  viewBuffer: GPUBuffer,
  params: GPUBuffer,
  lights: GPUBuffer,
) {
  const named = groups.identity.next
  named[0] = layout
  named[1] = set.paramsBuffer
  named[2] = set.nodes
  named[3] = set.pageIndex
  named[4] = set.voxels
  named[5] = nodes.nodeCoord
  named[6] = nodes.nodeData
  named[7] = nodes.nodeCounter
  named[8] = draws
  named[9] = viewBuffer
  named[10] = params
  named[11] = lights
  const held = heldProgramGroup(groups)
  if (held) return held
  const resources = voxelSetResources(set, nodes)
  resources.push({ buffer: draws }, { buffer: viewBuffer }, { buffer: params }, { buffer: lights })
  return keptProgramGroup(
    device,
    layout,
    groups,
    sequentialEntries(resources),
    `${HAIR_STRANDS_PASS_PREFIX}sampled masks`,
  )
}

const SAMPLE_PASS: GPUComputePassDescriptor = {
  label: `${HAIR_STRANDS_PASS_PREFIX}sampled lights`,
}

/** The bind group of the pass that draws the lights of the samples: the samples, the draws, the view, the uniform, the lights and their
 *  tiles, the table of the fibre; made again when one moved. */
function sampleGroup(
  device: GPUDevice,
  held: DeviceHair,
  sample: ProgramGroups,
  nodes: HairNodes,
  draws: GPUBuffer,
  viewBuffer: GPUBuffer,
  lights: GPUBuffer,
  lightTiles: GPUBuffer,
  fibre: { lut: GPUTextureView; sampler: GPUSampler },
) {
  // The sampling's group named in place, its entries listed only where it is made.
  const named = sample.identity.next
  named[0] = held.sample.layout
  named[1] = nodes.nodeCoord
  named[2] = nodes.nodeData
  named[3] = nodes.nodeCounter
  named[4] = draws
  named[5] = viewBuffer
  named[6] = held.params
  named[7] = lights
  named[8] = lightTiles
  named[9] = fibre.lut
  named[10] = fibre.sampler
  return (
    heldProgramGroup(sample) ??
    keptProgramGroup(
      device,
      held.sample.layout,
      sample,
      [
        { binding: B.nodeCoord, resource: { buffer: nodes.nodeCoord } },
        { binding: B.nodeData, resource: { buffer: nodes.nodeData } },
        { binding: B.nodeCounter, resource: { buffer: nodes.nodeCounter } },
        { binding: B.draws, resource: { buffer: draws } },
        { binding: B.view, resource: { buffer: viewBuffer } },
        { binding: B.params, resource: { buffer: held.params } },
        { binding: B.lights, resource: { buffer: lights } },
        { binding: B.tiles, resource: { buffer: lightTiles } },
        { binding: B.lut, resource: fibre.lut },
        { binding: B.lut + 1, resource: fibre.sampler },
      ],
      `${HAIR_STRANDS_PASS_PREFIX}sampled draws`,
    )
  )
}

/**
 * Draws the lights of each sample of the strands and traces their transmittance through the voxels, into the buffer of draws (grown, the one it replaces retired). `voxels` the strands' volume and the settings of its
 * transmittance, none: the masks are left empty (all visible). Call only where `sampledHairReady` holds.
 */
export function encodeSampledHair(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  view: Pick<HairViewGpu, 'told' | 'record' | 'viewBlock'>,
  eye: ArrayLike<number>,
  voxels: { set: HairVoxelSet; settings: HairVoxelSettings } | undefined,
  fibre: { lut: GPUTextureView; sampler: GPUSampler; components: number },
): SampledHair {
  const values = followSampledLights(rt)
  const held = deviceOf(rt, device)
  const kept = heldHairOf(rt)
  const { nodes, needed } = view.record!
  const viewBuffer = view.viewBlock.buffer
  // The samples this image may store (`HairImage.maxNodes`), in the steps their own room grows by: not the buffers', which keep the
  // room of the largest image drawn.
  const room = hairNodeRoom(needed)
  const count = drawsOf(rt, device, view, values, room)
  const draws = ensureDraws(device, held, room * hairDrawStride(count))
  const direct = directLightResources(rt)
  const tiles = directTiles()
  const data = hairParams(rt, values, count, tiles, eye, voxels, fibre.components)
  device.queue.writeBuffer(held.params, 0, data)
  const placeholders = rt.gpu.deferred!.placeholders
  const lights = direct.lights!
  const lightTiles = direct.tiles ?? placeholders.tiles
  const pass = encoder.beginComputePass(SAMPLE_PASS)
  pass.setPipeline(held.sample.pipeline.get()!)
  pass.setBindGroup(
    0,
    sampleGroup(device, held, kept.sample, nodes, draws, viewBuffer, lights, lightTiles, fibre),
  )
  pass.dispatchWorkgroupsIndirect(nodes.nodeArgs, 0)
  if (voxels) {
    const stage = maskStage(rt, device, held, voxels.settings.mipTraversal)
    pass.setPipeline(stage.pipeline.get()!)
    pass.setBindGroup(
      0,
      maskGroup(
        device,
        stage.layout,
        kept.mask,
        voxels.set,
        nodes,
        draws,
        viewBuffer,
        held.params,
        lights,
      ),
    )
    pass.dispatchWorkgroupsIndirect(nodes.nodeArgs, 0)
  }
  pass.end()
  const drawn = kept.drawn
  drawn.draws = draws
  drawn.word = count | (values.sampledLightsDirectional ? 8 : 0)
  return drawn
}

/** Frees the strands' passes of a device (the module's stop, a session's close): its buffers
 *  retired, an image being encoded may still name them. Whether it held them. */
export function disposeSampledHair(device: GPUDevice) {
  const held = devices.get(device)
  if (held) retire(device, held.params)
  if (held?.draws) retire(device, held.draws)
  return devices.delete(device)
}
