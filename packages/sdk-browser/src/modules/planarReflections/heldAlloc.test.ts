// A planar reflection's composite is encoded at every image over its kept group (`encodePlanarComposite`): its pass and the entries a
// group made again reads are kept on the reflection's GPU state, the pass's view rewritten — an image makes nothing, measured as the
// optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first). It made a closure
// of the group's entries and a pass descriptor with its attachments at each image.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolvePlanarReflection } from '../../../../sdk-core/src/scene/planarReflection/contracts.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { deviceLimits } from '../../../../../tests/kit/fakeDevice/limitRules.ts'
import type { ScreenSpaceInputs } from '../../lighting/screenSpaceTracing/frame.ts'
import { commitSubmitted } from '../../gpu/core/frameRetire.ts'
import { createPlanarGpu, encodePlanarComposite, encodePlanarPrefilter } from './held.ts'
import { planarPlane } from './mirror.ts'
import type { PlanarPipelines } from './pipelines.ts'

test('a composite over the views it bound the image before creates nothing', () => {
  installGpuGlobals()
  let groups = 0
  // The kit's device limits, which the reflection's image is held to (`sizedTexture`).
  const device = {
    limits: deviceLimits(),
    createBuffer: ({ size }: GPUBufferDescriptor) => ({ size, destroy() {} }),
    createTexture: () => ({ createView: () => ({}), destroy() {} }),
    createSampler: () => ({}),
    createBindGroup: () => (groups++, {}),
    queue: { writeBuffer() {}, writeTexture() {} },
  } as unknown as GPUDevice
  const pass = { setPipeline() {}, setBindGroup() {}, setViewport() {}, draw() {}, end() {} }
  const encoder = { beginRenderPass: () => pass } as unknown as GPUCommandEncoder
  const gpu = createPlanarGpu(device)
  const reflection = resolvePlanarReflection({ id: 'lake' })
  const plane = planarPlane(reflection)
  // A program made once, as a compiled pipeline's is: a getter that made one at each call was the test's bytes.
  const program = {}
  const pipeline = { ready: true, get: () => program }
  const pipelines = {
    prefilter: pipeline,
    composite: { scene: pipeline, screen: pipeline },
    layouts: { prefilter: {}, composite: {} },
  } as unknown as PlanarPipelines
  const projection = new Float64Array(16).fill(1)
  encodePlanarPrefilter(
    device,
    encoder,
    pipelines,
    gpu,
    reflection,
    plane,
    { world: new Float64Array(16), projection, near: 0.1 },
    {} as GPUTextureView,
    {} as GPUTextureView,
    [8, 8],
    [8, 8],
    undefined,
  )
  commitSubmitted(encoder)
  const inputs = {
    view: {},
    depth: { resources: [{}, {}] },
    normals: {},
    flags: {},
    lobes: {},
    vectors: {},
    sampler: {},
  } as unknown as ScreenSpaceInputs
  const target = {} as GPUTextureView
  const image = () =>
    encodePlanarComposite(
      device,
      encoder,
      pipelines,
      gpu,
      reflection,
      plane,
      inputs,
      target,
      'scene',
    )
  image()
  assert.equal(groups, 2, 'the prefilter’s group and the composite’s, made once')
  const bytes = grown(image, [image, encodePlanarComposite]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
  assert.equal(groups, 2, 'kept')
})
