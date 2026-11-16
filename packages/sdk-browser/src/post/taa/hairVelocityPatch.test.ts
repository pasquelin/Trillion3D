// The hair strands' patch of the velocity stage (`velocity.ts`, `hairPrograms`, `hairPatch`): the
// stage's program makes none of it — no layout of the strands' group, no pipeline, no rule — until
// it is asked (`askHairVelocityProgram`, the strands' code's ask) or a strand is patched; once
// asked, an image that patches the strands dispatches the pipeline their type names after the
// surfaces' own vectors, as it did when every page made it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { VELOCITY_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { taaInputs } from './frame.fixture.ts'
import {
  askHairVelocityProgram,
  askVelocityProgram,
  createVelocity,
  type HairVelocityInputs,
} from './velocity.ts'

/** The strands' samples a patch reads, taking a pixel's velocity by `type`. */
const strands = (type: HairVelocityInputs['type']): HairVelocityInputs => ({
  type,
  coverageThreshold: 0.5,
  threshold: 2,
  depth: {} as GPUTextureView,
  coverageMap: {} as GPUTextureView,
  nodeIndex: {} as GPUTextureView,
  nodes: {} as GPUBuffer,
})

/** The entry points of the compute pipelines `encoder`'s passes set, in order. */
function entriesSet(encoder: GPUCommandEncoder) {
  const seen: string[] = []
  const begin = encoder.beginComputePass.bind(encoder)
  encoder.beginComputePass = (descriptor) => {
    const pass = begin(descriptor)
    const set = pass.setPipeline.bind(pass)
    pass.setPipeline = (pipeline) => {
      seen.push((pipeline as unknown as { entryPoint: string }).entryPoint)
      set(pipeline)
    }
    return pass
  }
  return seen
}

test("the stage's program makes nothing of the strands' patch until it is asked, and makes it once", async () => {
  const { device, computePipelines, bindGroupLayouts } = fakeDevice()
  const pipelines = () =>
    computePipelines.filter(({ compute }) => compute.entryPoint?.startsWith('hairVelocity')).length
  const layouts = () =>
    bindGroupLayouts.filter(({ label }) => label === `${VELOCITY_PASS} hair`).length
  void askVelocityProgram(device, false)
  void askVelocityProgram(device, true)
  await pipelinesSettled(device)
  assert.equal(pipelines(), 0, 'no pipeline of the strands')
  assert.equal(layouts(), 0, "no layout of the strands' group")
  askHairVelocityProgram(device)
  askHairVelocityProgram(device)
  await pipelinesSettled(device)
  assert.equal(pipelines(), 3, 'the nearest, the mean and the largest')
  assert.equal(layouts(), 1)
})

test("an image patches the strands' vectors by the pipeline their type names, its rule made by the first and given back with the stage", async () => {
  const { device, buffers, destroyed } = fakeDevice()
  const velocity = createVelocity(device)
  velocity.ensure(8, 4)
  const rules = () =>
    buffers.filter(({ label }) => label === 'Trillion3D hair velocity rule').length
  assert.equal(rules(), 0, 'a stage that patches no strand holds no rule')
  void askVelocityProgram(device, false)
  askHairVelocityProgram(device)
  await pipelinesSettled(device)
  const encoder = device.createCommandEncoder()
  const set = entriesSet(encoder)
  velocity.encode(encoder, taaInputs(), [8, 4], false)
  const steps = new ComputeRun().begin(encoder)
  velocity.encodeHair(steps, strands('closest'))
  velocity.encodeHair(steps, strands('max'))
  steps.end()
  assert.deepEqual(set, ['surfaceVelocity', 'hairVelocity', 'hairVelocityOfSamples'])
  assert.equal(rules(), 1, 'one rule, made by the first patch')
  velocity.dispose()
  assert.ok(
    destroyed.some(({ label }) => label === 'Trillion3D hair velocity rule'),
    'the rule given back with the stage',
  )
})
