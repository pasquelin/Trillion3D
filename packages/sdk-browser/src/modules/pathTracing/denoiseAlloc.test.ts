// The path tracer's denoiser at every image (`encodeDenoise`): its dispatches kept and reset (`DenoisePasses`), the views it binds made
// with the textures (`DenoiseGpu`, `PathTracingImages`), each dispatch's group kept by its slot and made again only where a resource
// moved — the ping-pong's image, the frame shown and the variance map taking turns —: once its sets are made, an image of the prepass,
// the spatial and the temporal stages makes no bind group, no view and no object, measured as the optimiser compiles it, escape analysis
// off, on a process of its own (`heapGrowth.fixture.ts`, imported first). It made a pass list, a view a resource and a group a dispatch.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { PATH_TRACING_RULES } from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { DenoiseGpu } from './denoiseGpu.ts'
import {
  denoiseNeedsOf,
  encodeDenoise,
  newDenoiseState,
  type DenoiseImage,
} from './encodeDenoise.ts'
import type { DenoisePipelines } from './denoisePipelines.ts'
import type { PathTracingFrame } from './framePlan.ts'
import type { PathTracingGpu, PathTracingImages } from './gpuState.ts'

test('an image of the denoiser, its three stages run, makes no group, no view and no object once its sets are made', () => {
  installGpuGlobals()
  let made = 0
  const device = {
    limits: { minUniformBufferOffsetAlignment: 256 },
    createTexture: ({ mipLevelCount }: GPUTextureDescriptor) => ({
      mipLevelCount: mipLevelCount ?? 1,
      createView: () => (made++, {}),
      destroy() {},
    }),
    createBuffer: ({ size }: GPUBufferDescriptor) => ({ size, destroy() {} }),
    createBindGroup: () => (made++, {}),
    queue: { writeBuffer() {} },
  } as unknown as GPUDevice
  const pass = { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} }
  const encoder = {
    beginComputePass: () => pass,
    copyTextureToTexture() {},
  } as unknown as GPUCommandEncoder
  // A pipeline made once, as a compiled kernel's is: a getter that made one at each dispatch was the test's bytes.
  const program = {}
  const kernel = { pipeline: { get: () => program }, layout: {} }
  const pipelines = Object.fromEntries(
    [
      'mip',
      'align',
      'blur',
      'merge',
      'subtract',
      'reject',
      'resolve',
      'fusion',
      'prepass',
      'texture',
      'spatial',
    ].map((name) => [name, kernel]),
  ) as unknown as DenoisePipelines
  const settings = resolveSettings(PATH_TRACING_RULES, {
    pathTracing: true,
    pathTracingDenoiseKind: true,
    pathTracingNeighbourDenoise: true,
    pathTracingHistoryDenoise: true,
  })
  const size = [256, 256] as const
  const dgpu = new DenoiseGpu(device, size, denoiseNeedsOf(settings))
  assert.ok(dgpu.motion, 'the temporal stage estimates the motion')
  const imageOf = (): PathTracingImages =>
    ({
      radiance: {},
      albedo: {},
      normal: {},
      radianceView: {},
      albedoView: {},
      normalView: {},
      radianceCopy: {},
      albedoCopy: {},
      normalCopy: {},
    }) as unknown as PathTracingImages
  const gpu = { images: [imageOf(), imageOf()], cameraNormalsView: {} } as unknown as PathTracingGpu
  const frame = {
    stages: ['denoiserPrepass', 'temporalDenoiser'],
    denoise: true,
    needsMoreRays: true,
    maxSamples: 1 << 20,
  } as unknown as PathTracingFrame
  const input = {
    device,
    encoder,
    pipelines,
    gpu,
    dgpu,
    state: newDenoiseState(),
    settings,
    frame,
    iteration: 0,
    image: 0 as 0 | 1,
    exposure: 1,
  } satisfies DenoiseImage
  const image = (i: number) => {
    input.image = (i & 1) as 0 | 1
    input.iteration = i
    encodeDenoise(input)
  }
  for (let i = 0; i < 8; i++) image(i)
  assert.ok(input.state.outcome.views, 'the temporal stage ran')
  const before = made
  for (let i = 8; i < 16; i++) image(i)
  assert.equal(made, before, 'no group nor view made once the sets are')
  const bytes = grown(image, [image, encodeDenoise]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
