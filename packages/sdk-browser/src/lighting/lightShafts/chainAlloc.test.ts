// An image of light shafts drawn as the one before allocates nothing: where its light stands
// (`lightShaftOrigin`), its plan (`planLightShafts`), each chain's passes and temporal filter —
// their uniforms, slots and groups' bindings (`drawLightShaftChain`) —, the histories a light gone
// takes with it (`keepHistories`), the bytes counted, the fog's mask slots and the temporal record
// (`shaftTemporal`) are each written in place, where every image made the lights' list, the chains,
// the plan's sizes, the frame, a set of the ids, a slot record per draw and the bindings' lists.
// The device, the programs and the encoder are the test's own, which are not what is measured.
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { lightShaftOf } from '../../../../sdk-core/src/scene/light/lightShafts.ts'
import { NO_CAMERA } from '../../frame/backend/state/previousCamera.ts'
import { createTaaFrameState } from '../../post/taa/frameState.ts'
import { createLightShaftDraw } from './draw.ts'
import { lightShaftOrigin, type HeldLightShaftOrigin } from './layout.ts'
import { LIGHT_SHAFT_MASK_FLOATS, writeLightShaftMaskSlots } from './mask.ts'
import { createLightShaftPlan, planLightShafts, type LightShaftPlanInput } from './plan.ts'
import type { LightShaftPrograms } from './programs.ts'
import { drawLightShaftChain, type LightShaftFrame } from './run.ts'
import { createLightShaftTargets } from './targets.ts'
import { shaftTemporal } from './temporal.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

installGpuGlobals()

/** A device that makes what the targets and the draws ask, each call answering at once. */
const made = { buffers: 0, textures: 0, groups: 0 }
const device = {
  createBuffer: ({ size }: GPUBufferDescriptor) => (made.buffers++, { size, destroy() {} }),
  createTexture: ({ size, format }: GPUTextureDescriptor) => {
    made.textures++
    const { width, height } = size as GPUExtent3DDict
    return { width, height, format, createView: () => ({}), destroy() {} }
  },
  createBindGroup: () => (made.groups++, {}),
  queue: { writeBuffer() {} },
} as unknown as GPUDevice

/** Programs every pass of which is compiled. */
const PIPELINE = {}
const program = { layout: {}, pipeline: { get: () => PIPELINE } }
const programs = {
  passes: { occlusion: program, bloom: program, blur: program, finish: program, apply: program },
  temporal: program,
  sampler: {},
  ready: () => true,
} as unknown as LightShaftPrograms

const renderPass = {
  setViewport() {},
  setPipeline() {},
  setBindGroup() {},
  draw() {},
  end() {},
}
const encoder = { beginRenderPass: () => renderPass } as unknown as GPUCommandEncoder

test('an image of light shafts drawn as the one before allocates nothing', () => {
  const settings = lightShaftOf({
    id: 'sun',
    kind: 'directional',
    shaftOcclusion: true,
    shaftBloom: true,
  } as never)
  const origin: HeldLightShaftOrigin = { w: 0, pixel: [0, 0] }
  const lights = [{ settings, origin }]
  const ids = ['sun']
  const identity = Float64Array.from(IDENTITY_MATRIX4)
  const eye = new Float64Array(3)
  const DOWN = [0.2, -1, 0.1] as const
  const view = { width: 60, height: 30 }
  const input: LightShaftPlanInput = {
    quality: {
      lightShafts: true,
      lightShaftDownsample: 2,
      lightShaftTemporalFilter: true,
      lightShaftSmoothPasses: 3,
    },
    allocated: { width: 64, height: 32 },
    view,
    lights,
    count: 1,
    temporal: true,
  }
  const plan = createLightShaftPlan()
  const targets = createLightShaftTargets(device)
  planLightShafts(input, plan)
  const state = createTaaFrameState()
  state.active = true
  state.hasHistory = true
  const taa = { frame: state }
  const camera = { viewProjection: identity, eye }
  const pre = { now: 1, exposure: 1 }
  const temporal = shaftTemporal(taa, camera, pre, undefined)!
  const frame: LightShaftFrame = {
    encoder,
    programs,
    targets,
    draw: createLightShaftDraw(device),
    images: targets.imagesFor(plan.sizes),
    sizes: plan.sizes,
    lit: {} as GPUTextureView,
    depth: {} as GPUTextureView,
    quality: { lightShaftFirstStepDistance: 0.1 },
    projection: identity,
    exposure: 1,
    cameras: { image: 0, before: NO_CAMERA },
    temporal,
  }
  const maskWords = new Float32Array(LIGHT_SHAFT_MASK_FLOATS)
  let bytes = 0
  const image = (i: number) => {
    // A jitter of eight phases: the temporal weights are made again at each image.
    state.jitter[0] = ((i & 7) - 3.5) / 8
    frame.cameras.image = i
    lightShaftOrigin(identity, eye, settings, DOWN, view, origin)
    planLightShafts(input, plan)
    targets.begin()
    for (let at = 0; at < plan.occlusions; at++) {
      const chain = plan.occlusion[at]
      const history = targets.history('occlusion', plan.sizes)
      drawLightShaftChain(frame, chain, lights[chain.light], history, at > 0)
    }
    targets.keepHistories(ids, 1)
    for (let at = 0; at < plan.blooms; at++) {
      const chain = plan.bloom[at]
      const history = targets.history(ids[chain.light], plan.sizes)
      drawLightShaftChain(frame, chain, lights[chain.light], history, true)
    }
    writeLightShaftMaskSlots(maskWords, plan.sizes)
    shaftTemporal(taa, camera, pre, temporal)
    bytes = targets.bytes
  }
  // Two images: the histories' images taking turns, each slot's two groups made.
  image(0)
  image(1)
  const before = { ...made }
  const allocated = grown(image, [image, drawLightShaftChain, planLightShafts]) / SAMPLES
  assert.ok(allocated < 1, `${allocated} bytes an image of two chains`)
  assert.deepEqual(made, before, 'no buffer, texture nor group made after the first two images')
  assert.deepEqual([plan.occlusions, plan.blooms], [1, 1])
  assert.equal(plan.occlusion[0].stepCount, 6, 'the reduction, the filter, three blurs, the end')
  assert.ok(bytes > 0)
})
