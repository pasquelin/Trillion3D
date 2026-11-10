// The first image of a pass finds what its step of the analysis grid asks made before it: the
// targets at that step (`analysisStepAsked`, read by `ensureTaaTargets`) and the programs of the
// shading rejection on the render texels, asked with them; it remakes no target, drops no history
// and is drawn at the jitter sample the pass starts at, as every image after it at the next.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { TAA_LEVEL_KNOBS } from './levels.ts'
import { runtime, taaInputs, taaShape, taaSlices } from './frame.fixture.ts'
import { createTemporalAntialiasing } from './temporalAntialiasing.ts'
import { createVelocity } from './velocity.ts'
import { ensureTaaTargets } from './prepare.ts'
import type { FrameSize } from '../../frame/backend/state/renderScale.ts'

const turns = async (count: number) => {
  for (let i = 0; i < count; i++) await new Promise((done) => setImmediate(done))
}

/** The programs of the shading rejection on the render texels a device made: its `STEP` 1. */
const fineMade = (pipelines: GPUComputePipelineDescriptor[]) =>
  pipelines.filter(({ compute }) => compute.constants?.STEP === 1).length

test('the analysis made at a step has its programs asked with its targets: its first image runs', async () => {
  const shape = taaShape(16, 8)
  for (const [step, work] of [
    [1, TAA_LEVEL_KNOBS.high.thinWork],
    [2, TAA_LEVEL_KNOBS.high.work],
  ] as const) {
    const { device, computePipelines } = fakeDevice()
    const temporal = await createTemporalAntialiasing(device, createVelocity(device))
    temporal.resize(shape, 8, 4, step)
    await turns(5)
    const made = fineMade(computePipelines)
    assert.ok(temporal.ready(taaInputs(), taaSlices(shape), work, false), `step ${step}: ready`)
    assert.equal(made > 0, step === 1, `step ${step}: the render texels' programs made before`)
    assert.equal(fineMade(computePipelines), made, `step ${step}: none made at its first image`)
    temporal.dispose()
  }
})

test("the first eight images at the step 1 are drawn at the pass's first eight jitter samples", async () => {
  const { rt, device, frame } = runtime()
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  rt.gpu.temporal = temporal as never
  Object.assign(rt.context, { temporalThinGeometry: true })
  const size: FrameSize = { width: 64, height: 32, renderWidth: 64, renderHeight: 32, apart: false }
  ensureTaaTargets(rt, size)
  assert.equal(temporal.shading.step, 1, 'the targets made at the step the image asks')
  await turns(5)
  const samples: number[] = []
  for (let i = 0; i < 8; i++) {
    samples.push(temporal.frame.sample)
    frame(true)
  }
  const { phases } = temporal.frame
  assert.deepEqual(
    samples,
    samples.map((_, i) => i % phases),
    'no image remakes the targets, drops the history or waits for a program',
  )
  temporal.dispose()
})
