// The exposure of an image, driven through the frame's own entry (`encodeExposure`) on a fake
// device: it adapts on the world's clock the engine is handed — a world that holds still, a world in
// slow motion, a page that was away — and not on the wall clock; an exposure the engine holds (a
// number, the manual method) is written into the meter's buffer each image, so that a switch back to
// a measuring method starts from it over a normal frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneChain } from '../filters/sceneChain.ts'
import { EXPOSURE_AT, exposureChanged } from './frame.ts'
import { EXPOSURE_BYTES, SCALES_AT, SHOWN_AT } from './meterLayout.ts'
import { createTaaFrameState } from '../taa/frameState.ts'
import { dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { AT, meterPrograms, within } from '../../modules/autoExposure/kit.fixture.ts'
import { encodedImage, image, metersOf, readyDevice, viewOf } from './exposureFrame.fixture.ts'

test('the exposure adapts on the world’s clock: a world held still moves it by none, slow motion by its own seconds', async () => {
  const { device, buffers } = await readyDevice()
  const world = Float64Array.of(10)
  const rt = viewOf(device, { worldClock: world })
  const meters = metersOf(buffers)
  // The wall clock leaps five seconds at each image while the world lived 16 ms, none, 4 ms.
  const seconds: number[] = []
  for (const [k, lived] of [0, 0.016, 0, 0.004].entries()) {
    world[0] += lived
    image(rt, device, 5000 * (k + 1))
    seconds.push(meters.uniform()[AT.speeds + 3])
  }
  assert.deepEqual(seconds, [0, 0.016, 0, 0.004].map(Math.fround))
})

test('an engine with no world adapts on the image clock, the wall clock taken once an image', async () => {
  const { device, buffers } = await readyDevice()
  const rt = viewOf(device)
  const meters = metersOf(buffers)
  const seconds: number[] = []
  for (const wall of [1000, 1016, 1016, 1048]) {
    image(rt, device, wall)
    seconds.push(meters.uniform()[AT.speeds + 3])
  }
  assert.deepEqual(seconds, [0, 0.016, 0, 0.032].map(Math.fround))
})

test('a held exposure is written into the exposure buffer each image and a switch back adapts from it', async () => {
  const { device, buffers, copies } = await readyDevice()
  const world = new Float64Array(1)
  const rt = viewOf(device, { worldClock: world })
  const meters = metersOf(buffers)
  const speeds = () => meters.uniform()[AT.speeds + 3]
  const jump = () => meters.uniform()[AT.response + 3]
  // Automatic for two images, then the manual method for a world's ten seconds, then automatic.
  image(rt, device, 0)
  world[0] = 0.016
  image(rt, device, 16)
  assert.equal(jump(), 0, 'a step, not a jump')
  Object.assign(rt.context, { exposureMethod: 'manual' })
  for (const at of [10, 10.016]) {
    world[0] = at
    const pre = image(rt, device, at * 1000)
    // f/4, 1/60 s, ISO 100: white point 960, the bias 1: 2/960 over the pre-exposure, the grey of
    // the local bias alone (the bias cancels in a manual exposure's grey).
    const held = pre.held!
    within(held.exposure, 2 / 960, 1e-9, 'the manual exposure')
    const buffer = meters.exposure()
    within(buffer[0], 2 / 960, 1e-6, 'the exposure')
    within(buffer[1], 2 / 960, 1e-6, 'the one asked')
    within(buffer[3], 2, 1e-6, 'the compensation')
    within(buffer[SHOWN_AT / 4], held.exposure / pre.now, 1e-6, 'the scale shown')
    within(buffer[SHOWN_AT / 4 + 2], Math.log2(0.18), 1e-6, 'the middle grey')
    assert.equal(buffer[SHOWN_AT / 4 + 1], 1, 'no local gain')
  }
  // The scale shown reached the composition's view and the grey the finishing's source.
  const view = buffers.find((buffer) => buffer.size === 1024)!
  const shown = new Float32Array(view.data.buffer, view.data.byteOffset + EXPOSURE_AT, 1)[0]
  within(shown, meters.exposure()[SHOWN_AT / 4], 1e-9, 'copied to the view')
  assert.ok(copies.some((copy) => copy.fromOffset === SHOWN_AT && copy.toOffset === EXPOSURE_AT))
  // Back to the histogram, a world's 16 ms later: a normal frame from the held exposure.
  Object.assign(rt.context, { exposureMethod: 'histogram' })
  world[0] = 10.032
  image(rt, device, 10032)
  within(speeds(), 0.016, 1e-6, 'the seconds since the last image, held or not')
  assert.equal(jump(), 0, 'no jump: the exposure moves from the one shown')
  within(meters.exposure()[0], 2 / 960, 1e-9, 'the update starts from the held exposure')
})

test('an automatic exposure held while its module is off stands in for the measure: the first measure after it jumps to its target', async () => {
  const { device, buffers } = await readyDevice()
  const world = new Float64Array(1)
  const rt = viewOf(device, { worldClock: world })
  const meters = metersOf(buffers)
  const jump = () => meters.uniform()[AT.response + 3]
  const gate = { drawn: true }
  Object.assign(rt.context, { autoExposureGate: gate })
  image(rt, device, 0)
  world[0] = 0.016
  image(rt, device, 16)
  assert.equal(jump(), 0, 'measured: a step, not a jump')
  // The module off for two images: the automatic exposure held as the manual method holds it.
  gate.drawn = false
  for (const at of [0.032, 0.048]) {
    world[0] = at
    assert.ok(image(rt, device, at * 1000).held, 'held, not measured')
  }
  // The module on again: no ramp from the stand-in, the measure jumps as at a view cut.
  gate.drawn = true
  world[0] = 0.064
  image(rt, device, 64)
  assert.equal(jump(), 1, 'the first measure after the stand-in jumps')
  world[0] = 0.08
  image(rt, device, 80)
  assert.equal(jump(), 0, 'the next one steps')
})

test('a manual exposure reads the local exposure’s contrast curves at its mean', async () => {
  const { device, buffers } = await readyDevice()
  const settings = { localExposureMiddleGreyBias: 0 }
  const rt = viewOf(device, { settings })
  Object.assign(rt.context, {
    exposureMethod: 'manual',
    localExposureHighlightContrastCurve: [[0, 0.5]],
    localExposureShadowContrastCurve: [[0, 2]],
  })
  image(rt, device, 0)
  const scales = metersOf(buffers).exposure()
  within(scales[SCALES_AT / 4], 0.5, 1e-6, 'the highlights’ scale')
  within(scales[SCALES_AT / 4 + 1], 2, 1e-6, 'the shadows’ scale')
})

test('a fixed exposure keeps no average luminance: the contrast curves are not read', async () => {
  const { device, buffers } = await readyDevice()
  const rt = viewOf(device, { exposure: 0.25 })
  Object.assign(rt.context, { localExposureHighlightContrastCurve: [[0, 0.5]] })
  image(rt, device, 0)
  assert.equal(metersOf(buffers).exposure()[SCALES_AT / 4], 1)
})

test('a fixed exposure is the number itself in the buffer, its grey the local bias’s alone', async () => {
  const { device, buffers } = await readyDevice()
  const rt = viewOf(device, { exposure: 0.25, settings: { localExposureMiddleGreyBias: 1 } })
  const pre = image(rt, device, 0)
  const buffer = metersOf(buffers).exposure()
  assert.equal(pre.held!.exposure, 0.25)
  within(buffer[0], 0.25, 1e-9, 'the exposure')
  within(buffer[3], 1, 1e-9, 'bias and curve are ignored')
  within(buffer[SHOWN_AT / 4 + 2], Math.log2(0.18 * 2), 1e-6, 'the grey')
})

test('a held exposure that does not change does no work on the GPU: no write, no copy to the readback, no mapping; the meter knows it at once', async () => {
  const { device, buffers, writes, copies } = await readyDevice()
  const rt = viewOf(device, { exposure: 0.25 })
  const exposure = () => buffers.find((buffer) => buffer.size === EXPOSURE_BYTES)!
  const staged = () =>
    copies.filter(({ to }) => String((to as { label?: string }).label).includes('readback'))
  const writesTo = (buffer: object) => writes.filter((write) => write.buffer === buffer)
  const pre = image(rt, device, 0)
  const meter = rt.gpu.exposure!
  assert.equal(meter.last, 0.25, 'its exposure the CPU’s own, with no readback to wait for')
  assert.equal(meter.moving, false, 'settled: nothing to draw again for')
  assert.equal(staged().length, 0, 'no copy to the readback')
  const [first, copiedFirst] = [writesTo(exposure()).length, copies.length]
  for (let k = 1; k <= 5; k++) image(rt, device, 16 * k)
  assert.equal(writesTo(exposure()).length, first, 'the buffer holds it: five images write nothing')
  assert.equal(copies.length - copiedFirst, 5, 'one copy an image: the scale shown into the view')
  assert.equal(staged().length, 0, 'and none to the readback')
  assert.equal(
    buffers.some(({ label }) => String(label).includes('readback')),
    false,
    'no staging buffer is made',
  )
  // A change writes what changed, once: the bias moves the compensation and the grey, not the exposure and its mean.
  Object.assign(rt.context, { localExposureMiddleGreyBias: 1 })
  image(rt, device, 100)
  const changed = writesTo(exposure()).slice(first)
  assert.equal(changed.length, 1)
  assert.ok(
    (changed[0].size ?? 0) <= 8 && (changed[0].offset ?? 0) >= 0,
    'in one write, words only',
  )
  within(
    new Float32Array(exposure().data.buffer, exposure().data.byteOffset, 8)[SHOWN_AT / 4 + 2],
    Math.log2(0.18 * 2),
    1e-6,
    'the grey',
  )
  assert.ok(pre.held, 'held')
})

test('the pre-exposure of the image before is kept once, on the pre-exposure: the ratio the temporal pass brings its history by', async () => {
  const { device } = await readyDevice()
  const rt = viewOf(device, { exposure: 0.25 })
  const first = image(rt, device, 0)
  assert.equal(first.previous, 1, 'none before the first')
  const [now] = [first.now]
  ;(rt.lights.store.environment as { exposure: number }).exposure = 0.5
  const second = image(rt, device, 16)
  assert.equal(second.previous, now, 'the image before’s number, kept once')
  assert.notEqual(second.now, now, 'the scene’s exposure moved')
  assert.equal(
    'previousPreExposure' in createTaaFrameState(),
    false,
    'the temporal pass keeps none of its own',
  )
})

test('a measuring image rewrites the exposure buffer: the held exposure after it is written again, though its words are what they were', async () => {
  const { device, buffers, writes } = await readyDevice()
  const rt = viewOf(device, { exposure: 'auto' })
  const exposure = (): object => buffers.find((buffer) => buffer.size === EXPOSURE_BYTES)!
  const writesTo = () => writes.filter((write) => write.buffer === exposure())
  Object.assign(rt.context, { exposureMethod: 'manual' })
  image(rt, device, 0)
  const held = writesTo().length
  image(rt, device, 16)
  assert.equal(writesTo().length, held, 'held twice, written once')
  Object.assign(rt.context, { exposureMethod: 'histogram' })
  image(rt, device, 32)
  Object.assign(rt.context, { exposureMethod: 'manual' })
  image(rt, device, 48)
  assert.equal(
    writesTo().length,
    held + 1,
    'the update rewrote the buffer: the held words go up again',
  )
})

test('an image dropped tells the meter nothing: the next moves by the world’s seconds since the last that ran, and the settings it never showed draw the view again', async () => {
  const { device, buffers } = await readyDevice()
  const world = new Float64Array(1)
  const rt = viewOf(device, { worldClock: world })
  const speeds = () => metersOf(buffers).uniform()[AT.speeds + 3]
  image(rt, device, 0)
  assert.equal(exposureChanged(rt), false, 'at rest on its settings')
  world[0] = 0.016
  Object.assign(rt.context, { localExposureMiddleGreyBias: 1 })
  const dropped = device.createCommandEncoder()
  encodedImage(rt, device, dropped, 16)
  dropSubmitted(dropped)
  assert.equal(exposureChanged(rt), true, 'its settings never shown: drawn again')
  world[0] = 0.032
  image(rt, device, 32)
  within(speeds(), 0.032, 1e-6, 'the seconds since the image that ran')
  assert.equal(exposureChanged(rt), false, 'shown now')
})

test('leaving the basic method forgets the groups over its grid: none holds its texture, a return makes them again', async () => {
  const { device, bindGroups } = await readyDevice()
  const rt = viewOf(device)
  const measureGroups = () =>
    bindGroups.filter(({ layout }) => layout === meterPrograms(device).measureLayout).length
  // The scene's chain the basic method reads its grid from: its last level, the setup's alpha averaged down.
  const scene = {
    need: () => undefined,
    view: () => ({}) as GPUTextureView,
    size: () => [512, 256],
    logged: true,
  } as unknown as SceneChain
  // The histogram reads the chain's half-size image: the same one, one group.
  const half = {} as GPUTextureView
  const halved = { need: () => undefined, view: () => half } as unknown as SceneChain
  image(rt, device, 0, { scene: halved })
  image(rt, device, 16, { scene: halved })
  assert.equal(measureGroups(), 1, 'the same image, one group')
  Object.assign(rt.context, { exposureMethod: 'basic' })
  image(rt, device, 32, { scene })
  assert.equal(measureGroups(), 2, 'the grid’s group')
  Object.assign(rt.context, { exposureMethod: 'histogram' })
  image(rt, device, 48, { scene: halved })
  // The cache was cleared on leaving: the histogram's image has a group made again, where a cache
  // that kept the grid's would have kept this one too.
  assert.equal(measureGroups(), 3, 'a group made again')
})
