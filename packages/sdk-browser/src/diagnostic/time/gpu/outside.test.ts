// The work outside the images (`outside.ts`): timed through the session's one door while a reader
// of the frame's time is open, each encoder whole (copies too), filed under its round; a round
// admitted at its opening alone, whatever work it brings, the images at their own cadence; the device's
// idle leaves that work and the views beside the main one out, on the session's one timeline,
// whichever lands first; the image path never goes through the door; the last reader closed, no
// round runs.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  finishTimed,
  frameOf,
  MS,
  ns,
  openOutside,
  outside,
  sampledImage as image,
  timedSession,
} from './imageTimer.fixture.ts'
import { openTime } from '../window.ts'
import { createTimeline } from './timeline.ts'
import { instrumentTimingEncoder, wrapEncoder } from './encoder.ts'
import { READER_EVERY } from './cadence.ts'
import { createViewGpuTiming } from '../../../frame/prepare/timing.ts'
import { createImagePart } from '../../../frame/render/encoder.ts'
import { drawPrime } from '../../../frame/render/primeStage.ts'
import { createSelectionUniforms } from '../../../gpu/core/selection.ts'
import { createEngineCamera } from '../../../camera/engineCamera.ts'
import { viewGroup, type WebgpuView } from '../../../frame/backend/state/view.ts'
import { VIEW_ROLE } from '../../why/names.ts'
import { setDebugMode } from '../../../session/host/debugMode.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'

installGpuGlobals()

test('open, the work outside the images is timed whole through the door, copies too, under its frame', async () => {
  const session = timedSession()
  const { f, rt, time, device } = session
  const reader = openTime(time)
  frameOf(rt, () => {
    // The previous poses: copies alone, which WebGPU times through no pass of their own.
    const poses = openOutside(session, 9, 9.2, 'Trillion3D previous poses')
    const from = device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_SRC }),
      to = device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST })
    poses.encoder.copyBufferToBuffer(from, 0, to, 0, 16)
    poses.submit()
    // The image: two passes over 16.9 ms on a 100 µs grid, through the raw door.
    const timer = rt.timing.gpuTiming!
    const image = timer.createEncoder(rt.run.frame)
    finishTimed(f, image, [10_000_000n, 10_300_000n, 10_300_000n, 26_900_000n])
    timer.submitted(image, {})
  })
  frameOf(rt) // its round closes as the next frame begins
  await reader.flush()
  const read = reader.read()!
  reader.close()
  const [first] = read.images
  assert.ok(Math.abs(first.gpuMs! - 16.9) < 1e-9, "the image's time, joined into its row")
  assert.ok(Math.abs(first.outsideMs! - 0.2) < 1e-9, "the copies' time, under the same frame")
  assert.equal(read.quantumNs, 100_000, "the browser's 100 µs grid, found from the timestamps")
  assert.ok(Math.abs(read.gpu.stages.outside.passes['Trillion3D previous poses'].mean - 0.2) < 1e-9)
  assert.equal(read.gpu.frame!.boundMs, 0.1, 'one submission: ± the quantum')
  const passes = Object.values(read.gpu.stages).filter((stage) => stage !== read.gpu.stages.outside)
  assert.equal(passes.flatMap((stage) => Object.keys(stage.passes)).length, 1, 'one label, summed')
  // Closed, the door is shut: an encoder is the device's own, no pass added to it.
  const before = f.passDescriptors.length
  device.createCommandEncoder({ label: 'Trillion3D previous poses' }).finish()
  assert.equal(f.passDescriptors.length, before, 'no bracket once closed')
})

test('a round with no work outside the images reads 0, never untimed: the time is per round sampled', async () => {
  const { rt, time } = timedSession()
  const reader = openTime(time)
  for (let k = 0; k < 4; k++) frameOf(rt)
  await reader.flush()
  const { images, gpu } = reader.read()!
  reader.close()
  // The fourth frame waits for the next read, its round still open.
  assert.deepEqual(
    images.map(({ outsideMs }) => outsideMs),
    [0, 0, 0],
  )
  assert.deepEqual([gpu.outside!.n, gpu.outside!.mean, gpu.stages.outside.mean], [3, 0, 0])
})

test('busy readbacks refuse a round with work and one without alike: neither is sampled', async () => {
  const session = timedSession()
  const { rt, time } = session
  const reader = openTime(time)
  // Two rounds with work, their readbacks in flight: both of the timer's.
  frameOf(rt, () => outside(session, 1, 2))
  frameOf(rt, () => outside(session, 3, 4))
  frameOf(rt) // no work, readbacks busy
  frameOf(rt, () => assert.equal(outside(session, 5, 6), false, 'refused: the device own'))
  frameOf(rt)
  await reader.flush()
  frameOf(rt)
  const { images, gpu } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ outsideMs }) => outsideMs),
    [1, 1, null, null, null],
    'the busy rounds untimed whatever they brought, never 0 for an empty one',
  )
  assert.equal(gpu.outside!.n, 2)
})

test("auto scale and a reader at 12: the images at the controller's cadence, the rounds at the reader's, the idle at most", async () => {
  const session = timedSession({ auto: true })
  const { rt, time } = session
  const reader = openTime(time, { every: READER_EVERY })
  // Frame k: the tiles at 20k + 7 ms, before its image at 20k + 10 to 20k + 16; each frame's
  // readbacks land before the next, as a page's.
  for (let k = 1; k <= 9; k++) {
    frameOf(rt, () => {
      outside(session, 20 * k + 7, 20 * k + 8)
      image(session, 20 * k + 10, 20 * k + 16)
    })
    await reader.flush()
  }
  const { images, gpu } = reader.read()!
  reader.close()
  assert.deepEqual(
    images.map(({ frame, gpuMs, outsideMs }) => [frame, gpuMs, outsideMs]),
    [
      [1, 6, 1],
      [2, 6, null],
      [3, null, null],
      [4, null, null],
      [5, null, null],
      [6, null, null],
      [7, 6, null],
      [8, 6, null],
    ],
    "the images 1, its pair 2, then 7 and 8; the rounds 1 and 13: neither waits for the other's",
  )
  // Image 2's gap, from 36 to 50 ms, its round's tiles at 47 untimed: counted in; so image 8's.
  assert.deepEqual([gpu.idleAtMost!.n, gpu.idleAtMost!.mean, gpu.idleAtMost!.max], [2, 14, 14])
})

test("a view drawn beside the main one shares the session's timeline: its work is no idle", async () => {
  const session = timedSession()
  const { rt, time } = session
  const reader = openTime(time)
  const view = { role: VIEW_ROLE.pageView, index: 0, timing: {} } as unknown as WebgpuView
  const beside = createViewGpuTiming(rt, session.device, view)!
  frameOf(rt, () => image(session, 10, 16))
  frameOf(rt, () => {
    // The view's image, between the two main ones on the device.
    const encoder = beside.createEncoder(100)
    finishTimed(session.f, encoder, ns(17, 19))
    beside.submitted(encoder, {})
    image(session, 20, 26)
  })
  await reader.flush()
  await beside.flush()
  reader.close()
  const main = viewGroup(rt, rt.views.main, 'timing')
  assert.deepEqual([main.lastGpuPassMs?.frame, main.lastGpuIdleMs], [2, 2], '4 ms less its 2')
})

test('the image path takes the raw door: a capture, a cut, sampled or not, are never work outside the images', () => {
  const session = timedSession()
  const { f, rt, time, device } = session
  const reader = openTime(time)
  ;(rt as unknown as { capture: { capturing: boolean } }).capture = { capturing: true }
  frameOf(rt, () => {
    const passes = f.passDescriptors.length
    createImagePart(rt, device).finish()
    createImagePart(rt, device, false).finish()
    assert.equal(f.passDescriptors.length, passes, "a capture's part and a plain cut's: no bracket")
    assert.equal(outside(session, 1, 2), true, 'the door open: the work outside the images timed')
  })
  reader.close()
})

test('the primed pyramid takes the raw door: untimed as on develop, never work outside the images, captured or not', () => {
  const session = timedSession()
  const { f, rt, time, device } = session
  const reader = openTime(time)
  const capture = { capturing: false }
  Object.assign(rt, {
    capture,
    gpu: { cache: {}, targetSize: [64, 64] },
    vis: { visBindGroupLayout: {}, concatPos: {}, pageTable: {}, gpuBins: {} },
  })
  Object.assign(rt.run, { selectionUniforms: createSelectionUniforms() })
  let primed!: GPUCommandEncoder
  // A cut with nothing to send: the draw stops there, its encoder made.
  const cut = { dispatch: (_: unknown, encoder: GPUCommandEncoder) => void (primed = encoder) }
  const prime = { matrix: new Float32Array(16), cut }
  const main = createSelectionUniforms()
  const draw = () =>
    drawPrime(rt, { device, prime, cam: createEngineCamera(), main, error: 1 } as never)
  frameOf(rt, () => {
    const passes = f.passDescriptors.length
    draw()
    assert.equal(
      rt.timing.gpuTiming!.isSampled(primed),
      false,
      'no image part: the controller fed as on develop',
    )
    assert.equal(f.passDescriptors.length, passes, 'no bracket: never outside work')
  })
  capture.capturing = true
  frameOf(rt, () => {
    const passes = f.passDescriptors.length
    draw()
    assert.equal(rt.timing.gpuTiming!.isSampled(primed), false, "a capture's: no image opened")
    assert.equal(f.passDescriptors.length, passes, 'the raw door: no bracket either')
  })
  reader.close()
})

test('the last reader closed, no round runs: nothing made nor sampled, debug mode on', (t: TestContext) => {
  const session = timedSession()
  const { f, rt, time } = session
  openTime(time).close()
  setDebugMode(true)
  t.after(() => setDebugMode(false))
  const passes = f.passDescriptors.length
  for (let k = 0; k < 30; k++) frameOf(rt, () => outside(session, 1, 2))
  assert.equal(rt.timing.outside, undefined, 'the outside timer dormant')
  assert.equal(f.passDescriptors.length, passes, 'no bracket, no pass added')
  assert.equal(time.samples.filed + time.frames.filed, 0)
})

test("the idle leaves out the work between the images in its gap, landing before or after the image's", () => {
  const heard: [number, number, number, number][] = []
  const timeline = createTimeline((...told) => heard.push(told))
  const span = (beginMs: number, endMs: number) => ({
    beginNs: BigInt(beginMs) * MS,
    endNs: BigInt(endMs) * MS,
  })
  timeline.read(1, span(0, 5))
  timeline.between([span(6, 7)])
  assert.equal(timeline.read(2, span(10, 15), 7), 4, 'a round landed first: taken off as read')
  assert.equal(timeline.spans, 1, 'one span taken off: one quantum more of error')
  timeline.between([span(8, 9), span(20, 21)])
  assert.deepEqual(
    heard,
    [[2, 7, 3, 2]],
    'a round landed after: the gap corrected, once, its round told',
  )
  timeline.between([span(30, 31)])
  assert.equal(heard.length, 1, 'work outside the gap changes nothing')
})

test("an instrumented encoder binds each of its encoder's methods once, at its first read", () => {
  const { f } = timedSession()
  const encoder = f.device.createCommandEncoder()
  const part = { at: [], names: [], order: -1, resolved: false }
  const wrapper = instrumentTimingEncoder(encoder, part, {} as never, {} as never, f.device)
  assert.equal(wrapper.copyBufferToBuffer, wrapper.copyBufferToBuffer)
  assert.equal(wrapper.beginComputePass, wrapper.beginComputePass)
})

test("a wrapped encoder answers its own keys alone: what they inherit is the encoder's", () => {
  const { f } = timedSession()
  const encoder = Object.assign(f.device.createCommandEncoder(), { toString: () => 'the encoder' })
  const wrapper = wrapEncoder(encoder, { finish: () => undefined })
  assert.equal(String(wrapper), 'the encoder', "toString is the encoder's, never Object's")
})
