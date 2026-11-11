// The first image of a pass finds what its step of the analysis grid asks made before it: the
// targets at that step (`analysisStepMade`, read by `ensureTaaTargets`) and the programs of the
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
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { measureBeforeTranslucency } from './frame.ts'

const turns = async (count: number) => {
  for (let i = 0; i < count; i++) await new Promise((done) => setImmediate(done))
}

/** The programs of the shading rejection on the render texels a device made: its `STEP` 1. */
const fineMade = (pipelines: GPUComputePipelineDescriptor[]) =>
  pipelines.filter(({ compute }) => compute.constants?.STEP === 1).length

/** The programs of the shading rejection on the grid of a history that resurrects a device made. */
const gridResurrectingMade = (pipelines: GPUComputePipelineDescriptor[]) =>
  pipelines.filter(
    ({ compute: { entryPoint, constants } }) =>
      entryPoint === 'rejectShading' && constants?.RESURRECTION === 1 && !constants.STEP,
  ).length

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
    // The grid's rejection of a history that resurrects, bound at the step 2 alone: made there only.
    assert.equal(gridResurrectingMade(computePipelines) > 0, step === 2, `step ${step}: the grid's`)
    temporal.dispose()
  }
})

/** The steps of the targets of the images a pass draws after the thin geometry detection is turned
 *  on at run time — a compile landing between two of them —, translucency drawn smaller where
 *  `reduced`; each image is drawn, none waiting for a program, its measures taken before the
 *  translucency on the targets the pass reads. */
async function stepsAfterThinTurnedOn(reduced: boolean) {
  const { rt, device, frame } = runtime()
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  rt.gpu.temporal = temporal as never
  if (reduced)
    rt.gpu.translucency = {
      phase: 'shown',
      colorView: {},
      reduced: { apart: true },
      drawn: [32, 16],
    } as never
  const size: FrameSize = { width: 64, height: 32, renderWidth: 64, renderHeight: 32, apart: false }
  ensureTaaTargets(rt, size)
  // The images before: their programs made, the translucency's smaller ones of a history that
  // resurrects included (at its first frames to resurrect from).
  for (let i = 0; i < 8; i++) (frame(true), await turns(5))
  let encoded = 0
  const encode = temporal.encode
  temporal.encode = (...args) => (encoded++, encode(...args))
  Object.assign(rt.context, { temporalThinGeometry: true })
  const steps: number[] = []
  for (let image = 0; image < 8; image++) {
    measureBeforeTranslucency(rt, device.createCommandEncoder(), {} as GPUTextureView)
    const measured = temporal.shading.step
    frame(true)
    assert.equal(temporal.shading.step, measured, `image ${image}: measured on the pass's targets`)
    assert.equal(encoded, image + 1, `image ${image} drawn`)
    assert.equal(pipelinesCompiling(device), false, `image ${image}: no frame waits for a program`)
    steps.push(temporal.shading.step)
    // The view draws on while the swap is to come (`taaConverging`), at rest as well.
    assert.equal(temporal.frame.swapPending, temporal.shading.step === 2, `image ${image}: pending`)
    if (image % 2) await turns(1)
  }
  temporal.dispose()
  return steps
}

/** The steps the targets of the images of `steps` changed to. */
const swapsOf = (steps: number[]) => steps.filter((step, k) => k > 0 && step !== steps[k - 1])

// A step asked at run time — the thin geometry detection turned on — holds no image: the images go
// on with the step the targets hold until the programs of the step asked are compiled, then the
// targets are made again for it, once.
test('the thin geometry detection turned on at run time holds no image: the step swaps once, its programs compiled', async () => {
  const steps = await stepsAfterThinTurnedOn(false)
  assert.equal(steps[0], 2, 'the first image after it draws the step the targets hold')
  assert.equal(steps.at(-1), 1, 'the last the step asked')
  assert.deepEqual(swapsOf(steps), [1], `one swap: ${steps}`)
})

// The same with translucency drawn smaller than the image: its own programs of the step asked
// (`reduced`) are compiled before the swap too.
test('turned on while translucency is drawn smaller, the swap waits for its programs too', async () => {
  const steps = await stepsAfterThinTurnedOn(true)
  assert.equal(steps.at(-1), 1)
  assert.deepEqual(swapsOf(steps), [1], `one swap: ${steps}`)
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
