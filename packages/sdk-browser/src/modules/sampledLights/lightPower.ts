/**
 * THE CHANGE OF EACH LIGHT'S POWER, run once an image before the sampled lighting needs it (`powerDeltaWgsl.ts`): the power of the lights of this image and of the image before (ping-pong), the pre-exposure
 * that power was measured under, and the ratios the draws of the surfaces and of the volume read (`encode` returns their buffer: `capacity` words of ratios, then `capacity` words of the rank each light had in the view's image before plus one, 0 for none). One of a view, its history being its own. Idempotent for an image.
 */
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { followsLast } from '../../frame/loop/imageNumber.ts'
import { startedComputeProgram } from '../../gpu/core/computeStages.ts'
import { swappedPipeline, type LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { computeBufferEntry, computeUniformEntry } from '../../gpu/core/computeBindings.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { lightPatternLayoutEntry } from '../../lighting/lightPattern/bindings.ts'
import { createPassGroup } from '../../lighting/deferred/passGroup.ts'
import {
  POWER_BINDING,
  POWER_DELTA_ENTRY,
  POWER_DELTA_THREADS,
  POWER_FRAME_WORDS,
  powerDeltaWgsl,
} from './powerDeltaWgsl.ts'

/** What an image gives the power pass. */
export interface LightPowerImage {
  image: number
  lights: GPUBuffer
  lightCount: number
  /** The rank each light had in the view's image before, plus one, 0 for none (`previousRanks.ts`). */
  previous: GPUBuffer
  lightPattern: GPUTextureView
  eye: ArrayLike<number>
  preExposure: number
  exposure: number
  /** `sampledLightsPowerDelta` and `sampledLightsPowerDeltaLightPatterns`. */
  measured: boolean
  lightPatterns: boolean
  /** The frame gate the pass's program tells its landing, swapped in while it compiles (`createLightPower`). */
  gate: LandingGate
}

/** The frame uniform of an image, written into `floats` and the words over the same bytes: the eye, the exposures and the switches. */
function writePowerFrame(
  floats: Float32Array,
  words: Uint32Array,
  input: LightPowerImage,
  valid: boolean,
) {
  floats[0] = input.eye[0]!
  floats[1] = input.eye[1]!
  floats[2] = input.eye[2]!
  floats[3] = 1
  floats[4] = input.preExposure
  floats[5] = input.exposure
  floats[6] = 0
  floats[7] = 0
  words[8] = input.measured ? 1 : 0
  words[9] = valid ? 1 : 0
  words[10] = input.lightPatterns ? 1 : 0
  words[11] = 0
}

/** What an image's group binds beside the image's own inputs: the power before and now, the ratios and the exposure before (written before each ask). */
interface PowerBound {
  frame: GPUBuffer
  input: LightPowerImage
  before: GPUBuffer
  now: GPUBuffer
  ratios: GPUBuffer
  exposureBefore: GPUBuffer
}

/** The group's entries over what `bound` holds now. */
const powerEntries = (bound: PowerBound): GPUBindGroupEntry[] => [
  { binding: POWER_BINDING.frame, resource: { buffer: bound.frame } },
  { binding: POWER_BINDING.lights, resource: { buffer: bound.input.lights } },
  { binding: POWER_BINDING.atlas, resource: bound.input.lightPattern },
  { binding: POWER_BINDING.before, resource: { buffer: bound.before } },
  { binding: POWER_BINDING.now, resource: { buffer: bound.now } },
  { binding: POWER_BINDING.ratios, resource: { buffer: bound.ratios } },
  { binding: POWER_BINDING.exposureBefore, resource: { buffer: bound.exposureBefore } },
  { binding: POWER_BINDING.previous, resource: { buffer: bound.input.previous } },
]

/** The bind group of an image: the lights, the power before and now, the ratios and the exposure before, kept while none of them is replaced (the two turns of the ping-pong keep a group each).
 *  `named` is the list the group's names are written into, `entries` lists `bound`'s entries where a group is made. */
function powerGroup(
  group: ReturnType<typeof createPassGroup>,
  bound: PowerBound,
  named: unknown[],
  entries: () => GPUBindGroupEntry[],
) {
  named[0] = bound.frame
  named[1] = bound.input.lights
  named[2] = bound.input.lightPattern
  named[3] = bound.before
  named[4] = bound.now
  named[5] = bound.ratios
  named[6] = bound.exposureBefore
  named[7] = bound.input.previous
  return group.get(named, entries)
}

/** The two buffers of power the images take turns with, and the buffer of ratios and previous ranks, of `capacity` lights. */
function createPowerBuffers(device: GPUDevice, capacity: number) {
  return {
    power: [0, 1].map((i) =>
      device.createBuffer({
        label: `Trillion3D sampled light power ${i}`,
        size: capacity * 4,
        usage: GPUBufferUsage.STORAGE,
      }),
    ),
    ratios: device.createBuffer({
      label: 'Trillion3D sampled light power ratios',
      size: capacity * 4 * 2,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    }),
  }
}

const POWER_PASS: GPUComputePassDescriptor = { label: 'Trillion3D sampled light power' }

/** The pass that measures the change of the power of each light, a thread each. */
function dispatchPower(
  encoder: GPUCommandEncoder,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  lightCount: number,
) {
  const pass = encoder.beginComputePass(POWER_PASS)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(Math.max(1, ceilDiv(lightCount, POWER_DELTA_THREADS)))
  pass.end()
}

/** The pass's uniform and the two buffers of the pre-exposure the images take turns with. */
function createPowerUniforms(device: GPUDevice) {
  return {
    frame: device.createBuffer({
      label: 'Trillion3D sampled light power frame',
      size: POWER_FRAME_WORDS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    exposures: [0, 1].map((i) =>
      device.createBuffer({
        label: `Trillion3D sampled light power exposure ${i}`,
        size: 16,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
    ),
  }
}

/** The buffers of power and of ratios a view holds, and the lights they hold. */
interface PowerHeld {
  capacity: number
  power: GPUBuffer[]
  ratios: GPUBuffer | undefined
}

function releasePower(device: GPUDevice, held: PowerHeld) {
  for (const buffer of held.power) retire(device, buffer)
  if (held.ratios) retire(device, held.ratios)
  held.power = []
  held.ratios = undefined
  held.capacity = 0
}

/** The buffers made again where they hold fewer than `lightCount` lights; whether they were, the power before lost with them. */
function growPower(device: GPUDevice, held: PowerHeld, lightCount: number) {
  if (lightCount <= held.capacity) return false
  releasePower(device, held)
  held.capacity = Math.max(lightCount, 16)
  const made = createPowerBuffers(device, held.capacity)
  held.power = made.power
  held.ratios = made.ratios
  return true
}

/** What the group of turn `turn` binds: the image, the power before and now, the ratios and the exposure before. */
function bindTurn(
  bound: PowerBound,
  input: LightPowerImage,
  held: PowerHeld,
  exposures: GPUBuffer[],
  turn: number,
) {
  bound.input = input
  bound.before = held.power[turn ^ 1]!
  bound.now = held.power[turn]!
  bound.ratios = held.ratios!
  bound.exposureBefore = exposures[turn ^ 1]!
}

/** The power pass's program, its compile started: the frame, the lights, the atlas, the power before and now, the ratios and the
 *  exposures bound. */
const powerProgram = (device: GPUDevice, failed: (error: unknown) => void) =>
  startedComputeProgram(
    device,
    failed,
    'Trillion3D sampled light power',
    [
      computeUniformEntry(POWER_BINDING.frame),
      computeBufferEntry(POWER_BINDING.lights, 'read-only-storage'),
      lightPatternLayoutEntry(POWER_BINDING.atlas),
      computeBufferEntry(POWER_BINDING.before, 'read-only-storage'),
      computeBufferEntry(POWER_BINDING.now, 'storage'),
      computeBufferEntry(POWER_BINDING.ratios, 'storage'),
      computeBufferEntry(POWER_BINDING.exposureBefore, 'read-only-storage'),
      computeBufferEntry(POWER_BINDING.previous, 'read-only-storage'),
    ],
    powerDeltaWgsl(),
    POWER_DELTA_ENTRY,
  )

export function createLightPower(device: GPUDevice, failed: (error: unknown) => void) {
  const { layout, pipeline: stage } = powerProgram(device, failed)
  const groups = createPassGroup(device, layout)
  const { frame, exposures } = createPowerUniforms(device)
  const held: PowerHeld = { capacity: 0, power: [], ratios: undefined }
  let turn = 0
  let lastImage = -2
  let done = -1
  // What an image writes, in place: the frame's words, the pre-exposure, the group's names and what it binds.
  const frameBytes = new ArrayBuffer(POWER_FRAME_WORDS * 4)
  const frameFloats = new Float32Array(frameBytes)
  const frameWords = new Uint32Array(frameBytes)
  const preExposure = new Float32Array(1)
  const named: unknown[] = []
  const bound = { frame } as PowerBound
  const entries = () => powerEntries(bound)
  return {
    /** The buffer of the ratios (one 32-bit float per light, as words) of this image, none while the pass compiles: its program swapped
     *  in meanwhile (`programSwapped`), asked for the session's first image, which waits for it, started after it, no frame held — the
     *  image lit without the sampled lighting, which reads the ratios —, a page's read waiting for it and its landing telling `input.gate`. */
    encode(encoder: GPUCommandEncoder, input: LightPowerImage): GPUBuffer | undefined {
      if (done === input.image && held.ratios) return held.ratios
      const pipeline = swappedPipeline(device, stage, input.gate)
      if (!pipeline) return undefined
      let valid = followsLast(lastImage, input.image) && input.measured
      if (growPower(device, held, input.lightCount)) valid = false
      lastImage = input.image
      done = input.image
      turn ^= 1
      writePowerFrame(frameFloats, frameWords, input, valid)
      device.queue.writeBuffer(frame, 0, frameBytes)
      // The pre-exposure the power of this image is measured under is the next image's 'before'.
      preExposure[0] = input.preExposure
      device.queue.writeBuffer(exposures[turn]!, 0, preExposure)
      bindTurn(bound, input, held, exposures, turn)
      const group = powerGroup(groups, bound, named, entries)
      dispatchPower(encoder, pipeline, group, input.lightCount)
      return held.ratios
    },
    dispose() {
      releasePower(device, held)
      groups.release()
      retire(device, frame)
      for (const buffer of exposures) retire(device, buffer)
    },
  }
}
