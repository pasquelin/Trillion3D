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
import { pipelinesCompiling, programsAsked } from '../../lighting/deferred/compileLedger.ts'
import { measureBeforeTranslucency } from './frame.ts'
import { grantSubgroups, refusePipelines } from './programVariants.fixture.ts'
import { frameMadeBytes } from '../../frame/prepare/targetFunding.ts'
import { taaTargetBytes } from './historyTargets.ts'
import { wantedShapeOf } from './historyShape.ts'

const turns = async (count: number) => {
  for (let i = 0; i < count; i++) await new Promise((done) => setImmediate(done))
}

/** A frame drawn at its display's own 64×32. */
const SIZE: FrameSize = {
  width: 64,
  height: 32,
  renderWidth: 64,
  renderHeight: 32,
  scale: 1,
  apart: false,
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

/** What a run of a pass is made with: its translucency drawn smaller than the image (`reduced`),
 *  shown by every image, or by none before the image the step swaps at (`'atSwap'`, its targets
 *  made smaller all along), its device's features and subgroups (`waves`), the pipelines its driver
 *  refuses for good; and what asks the step 1: the thin geometry detection turned on, or an
 *  analysis view shown (`view`, its name). */
interface Run {
  reduced?: true | 'atSwap'
  waves?: boolean
  refuses?: (descriptor: GPUComputePipelineDescriptor) => boolean
  view?: string
}

/** The step of the targets of each image a pass draws after the step 1 is asked at run time — a
 *  compile landing between two of them —, and whether the swap was still to come (`swapPending`);
 *  each image is drawn, none waiting for a program, its measures taken before the translucency on
 *  the targets the pass reads. */
async function afterStepOneAsked({ reduced, waves, refuses, view }: Run = {}) {
  const { rt, device, frame } = runtime(waves ? { features: ['subgroups'] } : undefined)
  if (waves) grantSubgroups(device)
  if (refuses) refusePipelines(device, refuses)
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  rt.gpu.temporal = temporal as never
  const translucency = {
    phase: reduced === 'atSwap' ? 'idle' : 'shown',
    colorView: {},
    reduced: { apart: true },
    drawn: [32, 16],
  }
  if (reduced) rt.gpu.translucency = translucency as never
  ensureTaaTargets(rt, SIZE)
  // The images before: their programs made, the translucency's smaller ones of a history that
  // resurrects included (at its first frames to resurrect from).
  for (let i = 0; i < 8; i++) {
    frame(true)
    await turns(5)
  }
  let encoded = 0
  const encode = temporal.encode
  temporal.encode = (...args) => (encoded++, encode(...args))
  // An analysis view: the thin geometry's runs the whole analysis, the others the level's (`workOf`).
  if (view) Object.assign(rt.run, { diagnostic: view })
  else Object.assign(rt.context, { temporalThinGeometry: true })
  const steps: number[] = [],
    pending: boolean[] = []
  for (let image = 0; image < 8; image++) {
    let measured = 0
    // The measure before the translucency inside the image, under its number, as the engine
    // encodes it (`encodeClouds`): the image's measure and its pass are told one swap.
    frame(true, (encoder) => {
      measureBeforeTranslucency(rt, encoder, {} as GPUTextureView)
      measured = temporal.shading.step
      // Its layers shown smaller from the image the step swaps at, its swap decided before them.
      if (measured === 1) translucency.phase = 'shown'
    })
    assert.equal(temporal.shading.step, measured, `image ${image}: measured on the pass's targets`)
    assert.equal(encoded, image + 1, `image ${image} drawn`)
    assert.equal(pipelinesCompiling(device), false, `image ${image}: no frame waits for a program`)
    steps.push(temporal.shading.step)
    pending.push(temporal.frame.swapPending)
    if (image % 2) await turns(1)
  }
  temporal.dispose()
  return { steps, pending }
}

/** The steps the targets of the images of `steps` changed to. */
const swapsOf = (steps: number[]) => steps.filter((step, k) => k > 0 && step !== steps[k - 1])

/** Asserts the images of `run` swapped once to the step 1, the view drawing on (`taaConverging`)
 *  while the swap was to come. */
function swappedOnce({ steps, pending }: Awaited<ReturnType<typeof afterStepOneAsked>>) {
  assert.equal(steps[0], 2, 'the first image after it draws the step the targets hold')
  assert.deepEqual(swapsOf(steps), [1], `one swap: ${steps}`)
  assert.deepEqual(
    pending,
    steps.map((step) => step === 2),
    'pending till the swap',
  )
}

// A step asked at run time — the thin geometry detection turned on — holds no image: the images go
// on with the step the targets hold until the programs of the step asked are compiled, then the
// targets are made again for it, once.
test('the thin geometry detection turned on at run time holds no image: the step swaps once, its programs compiled', async () => {
  swappedOnce(await afterStepOneAsked())
})

// The same where the thin geometry's view is shown at run time: it runs the detection, so asks the
// step 1, and the images go on with the step the targets hold until its programs answer.
test('the thin geometry view shown at run time holds no image: the step swaps once', async () => {
  swappedOnce(await afterStepOneAsked({ view: 'taa-thin' }))
})

// Every other analysis view runs the level's analysis on its grid, the flicker measure with it: it
// shows what the grid of 2 × 2 decides for the page's own image, and swaps no step — a view that
// asked the step 1 showed a grid the page does not draw, its history started again.
test('an analysis view other than the thin geometry’s keeps the grid the level draws', async () => {
  for (const view of ['taa-flicker', 'taa-shading', 'taa-motion']) {
    const { steps, pending } = await afterStepOneAsked({ view })
    assert.deepEqual(swapsOf(steps), [], `${view}: no swap, ${steps}`)
    assert.ok(
      steps.every((step) => step === 2),
      `${view}: the grid of 2 × 2`,
    )
    assert.ok(!pending.some(Boolean), `${view}: no swap to come`)
  }
})

// The same with translucency drawn smaller than the image: its own programs of the step asked
// (`reduced`) are compiled before the swap too.
test('turned on while translucency is drawn smaller, the swap waits for its programs too', async () => {
  swappedOnce(await afterStepOneAsked({ reduced: true }))
})

// The same where no image showed the smaller layers before the very image of the swap: that image
// binds their programs of the step asked, which its swap, decided before it composed them, waited
// for too — the targets were made smaller.
test('translucency drawn smaller first shown at the swap holds no image', async () => {
  swappedOnce(await afterStepOneAsked({ reduced: 'atSwap' }))
})

// A twin the driver refuses (a wave rejection on the render texels) is no program the image runs
// (`fineStagesOf`): the swap waits for none.
test('turned on where the driver refuses the wave rejections, the swap comes all the same', async () => {
  swappedOnce(await afterStepOneAsked({ waves: true, refuses: (d) => !!d.label?.includes('wave') }))
})

// A program of the step asked the device refused for good never lands: the images keep the step the
// targets hold, a whole image, and the view is free to rest.
test('turned on where the device refuses the render texels’ rejection, the step stays and the view may rest', async () => {
  const { steps, pending } = await afterStepOneAsked({
    refuses: (d) => d.compute.constants?.STEP === 1,
  })
  assert.deepEqual(swapsOf(steps), [], `no swap: ${steps}`)
  assert.equal(pending.at(-1), false, 'no swap to come')
})

test("the first eight images at the step 1 are drawn at the pass's first eight jitter samples", async () => {
  const { rt, device, frame } = runtime()
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  rt.gpu.temporal = temporal as never
  Object.assign(rt.context, { temporalThinGeometry: true })
  ensureTaaTargets(rt, SIZE)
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

// A count of the bytes a frame makes reads the step its targets will be made at without telling the
// swap (`analysisStepRead`): it starts no program and writes no swap to come, the next image does.
test('the bytes a frame makes are counted at the step held, no swap told', async () => {
  const { rt, device } = runtime()
  const temporal = await createTemporalAntialiasing(device, createVelocity(device))
  rt.gpu.temporal = temporal as never
  Object.assign(rt, { blendState: { filtersDisplay: false } })
  ensureTaaTargets(rt, SIZE)
  await turns(5)
  // The step 1 asked, the targets holding the step 2: an image would tell the swap.
  Object.assign(rt.context, { temporalThinGeometry: true })
  const asked = programsAsked(device)
  const shape = wantedShapeOf(rt, temporal, 'max', SIZE.width, SIZE.height)
  assert.equal(frameMadeBytes(rt, SIZE), taaTargetBytes(SIZE, shape, 2), 'at the step held')
  assert.equal(programsAsked(device), asked, 'no program started')
  assert.equal(temporal.frame.swapPending, false, 'no swap to come written')
  temporal.dispose()
})
