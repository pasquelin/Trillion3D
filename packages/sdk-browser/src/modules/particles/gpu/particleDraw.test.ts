// The CPU half of the WebGPU particle draw (#755): the pass, its blends, the depth of field passes
// and the routed draw asked off the frame; the GPU's part is the recette's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import type { TranslucencyPass } from '../../../../../sdk-core/src/world/constants/index.ts'
import { translucencyPassBit } from '../../../blend/translucencyPasses.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createWebgpuParticleDraw } from './webgpuParticleDraw.ts'
import { emptyBuffer } from './poolBuffers.ts'
import { pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { PARTICLE_DRAW_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { frame, kept, renderRecorder, scene, view } from './particleDraw.fixture.ts'

test('WebGPU: one pass, fire then the nearer smoke, each with its blend; none without particles', async () => {
  const gpu = fakeDevice(),
    pools = scene()
  const draw = createWebgpuParticleDraw(
    gpu.device,
    kept,
    (e) => assert.fail(`${e}`),
    emptyBuffer(gpu.device),
  )
  const { encoder, log, attached } = renderRecorder()
  assert.equal(draw.draw([], frame(encoder)) + draw.draw([pools[2]], frame(encoder)), 0)
  assert.deepEqual(log(), [], 'no particle alive: no pass, no pixel')
  assert.equal(draw.draw(pools, frame(encoder)), 0, 'the look’s first draw starts its compile')
  await tick()
  assert.equal(draw.draw(pools, frame(encoder)), 2)
  assert.deepEqual(
    log(),
    [
      PARTICLE_DRAW_PASS,
      `${PARTICLE_DRAW_PASS} additive state 0`,
      `${PARTICLE_DRAW_PASS} premultiplied state 0`,
    ],
    'far to near',
  )
  // The translucency target alone.
  assert.deepEqual(attached(), [[view]])
  const blends = gpu.renderPipelines.map(({ fragment }) => {
    const { color, alpha } = (fragment!.targets as GPUColorTargetState[])[0].blend!
    return [color.dstFactor, alpha.srcFactor, alpha.dstFactor].join(' ')
  })
  // The layers' blends: fire adds its light and leaves the transmittance, smoke covers as an
  // alphaComposite layer does and lets the rest through.
  const over = 'one-minus-src-alpha'
  assert.deepEqual(blends, ['one zero one', `${over} zero ${over}`])
})

test('WebGPU: a pass of the depth of field draws the pools of that pass alone', async () => {
  const gpu = fakeDevice(),
    pools = scene({ translucencyPass: 'beforeDepthOfField' })
  const draw = createWebgpuParticleDraw(
    gpu.device,
    kept,
    (e) => assert.fail(`${e}`),
    emptyBuffer(gpu.device),
  )
  draw.draw(pools, frame(fakeDevice().device.createCommandEncoder()))
  await tick()
  // The fire is drawn before the depth of field, the smoke (the default pass) after it.
  const drawnOn = (pass: TranslucencyPass) => {
    const { encoder, log } = renderRecorder()
    const passes = translucencyPassBit(pass)
    return [draw.draw(pools, { ...frame(encoder), passes }), log().slice(1)] as const
  }
  assert.deepEqual(drawnOn('beforeDepthOfField'), [1, [`${PARTICLE_DRAW_PASS} additive state 0`]])
  assert.deepEqual(drawnOn('afterDepthOfField'), [
    1,
    [`${PARTICLE_DRAW_PASS} premultiplied state 0`],
  ])
})

test('WebGPU: the routed draw is asked off the frame, and the image that routes finds it compiled', async () => {
  const gpu = gatedDevice(),
    pools = scene()
  const draw = createWebgpuParticleDraw(
    gpu.device,
    kept,
    (e) => assert.fail(`${e}`),
    emptyBuffer(gpu.device),
  )
  await gpu.land()
  const routedMade = () =>
    gpu.renderPipelines.filter(({ fragment }) => fragment!.entryPoint === 'fsRouted')
  assert.deepEqual(routedMade(), [], 'no image routed a pool: none made')
  draw.askRouted(pools)
  assert.equal(pipelinesCompiling(gpu.device), true, "the session's first image waits for them")
  await gpu.land()
  assert.equal(pipelinesCompiling(gpu.device), false)
  const filter = { attachments: () => [], maskGroup: {} } as never
  const { encoder, log } = renderRecorder()
  assert.equal(draw.draw(pools, { ...frame(encoder), filter }), 2)
  assert.equal(log().length, 3, 'one pass, two routed draws')
  assert.equal(routedMade().length, 2, 'one per blend')
  assert.equal(gpu.compiled.sync, 0, 'compiled off the frame')
})
