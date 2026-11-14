// A capture while the display moves: it never reads an image kept at another size or drawn at a shape
// the size left; the exact one is a frame, drawn once what the device owes it came (`displayMoving.ts`).
// Nor targets no image of their size was submitted into: the image is drawn first, then read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { flushWebgpuPages } from '../render/flush.ts'
import { track } from '../../lighting/deferred/compileLedger.ts'
import { captureImage } from '../io/hostApi.ts'
import { moving, movingBackend } from './displayMoving.fixture.ts'
import { within } from '../../placement/append/classMove.fixture.ts'

test('a capture never reads an image kept at another size: it draws the exact one, and reads it', async (t) => {
  const { rt, frame, shown, draw } = await moving(t)
  await frame(40, 32)
  await frame(44, 32)
  assert.deepEqual(shown(), [40, 32])
  // A flush read the kept image back: that read serves no capture.
  await flushWebgpuPages(rt)
  const pixels = await captureImage(rt, draw)
  assert.deepEqual(shown(), [44, 32], 'at the size asked')
  assert.equal(pixels.length, 44 * 32 * 4)
  assert.equal(draw.mock.callCount(), 1, 'one image drawn for it')
})

test('a capture of targets made at another size whose frame was dropped — no image of their size submitted, no display kept — draws the image first and reads it', async (t) => {
  const { rt, frame, shown, draw } = await moving(t)
  // The frame that makes them has its cut held (its selection released): it draws nothing.
  const held = t.mock.method(rt.run.gpuSelection!, 'dispatch', () => undefined)
  await within(frame(40, 32), 'the frame at the new size')
  held.mock.restore()
  assert.deepEqual(shown(), [40, 32])
  assert.notEqual(rt.gpu.composedDisplay, rt.gpu.displayTexture, 'no image submitted into them')
  assert.equal(rt.gpu.shownDisplay, undefined, 'another size: none kept')
  const pixels = await within(captureImage(rt, draw), 'the capture')
  assert.equal(draw.mock.callCount(), 1, 'one image drawn for it')
  assert.equal(pixels?.length, 40 * 32 * 4)
})

test('a capture of targets no image was submitted into, while their cut stays held, is refused by name', async (t) => {
  const { rt, frame, draw } = await moving(t)
  t.mock.method(rt.run.gpuSelection!, 'dispatch', () => undefined)
  await within(frame(40, 32), 'the frame at the new size')
  await assert.rejects(within(captureImage(rt, draw), 'the capture'), /CAPTURE_NOT_READY/)
  assert.equal(draw.mock.callCount(), 1, 'the image asked once, dropped as its cut is held')
})

test('a capture never reads an image drawn at a shape the size left, back at the targets’ size', async (t) => {
  const { rt, frame, shown, draw } = await moving(t)
  await frame(40, 32)
  await frame(44, 32)
  await flushWebgpuPages(rt)
  // The size comes back to the targets' before any frame: the image held is 44 wide, in 40.
  rt.setup.viewport[0] = 40
  const pixels = await captureImage(rt, draw)
  assert.equal(draw.mock.callCount(), 1, 'the image drawn again')
  assert.deepEqual(shown(), [40, 32])
  assert.equal(pixels.length, 40 * 32 * 4)
})

test('a capture waits for targets made aside: they would hold the size back', async (t) => {
  const { rt, frame, draw } = await moving(t)
  await frame(40, 32)
  await frame(44, 32)
  let settle = () => {}
  const done = new Promise<void>((answered) => (settle = answered))
  const grant = { mode: 'aside', settled: false, done } as unknown as NonNullable<
    typeof rt.gpu.targetGrant
  >
  rt.gpu.targetGrant = grant
  const capturing = captureImage(rt, draw)
  await new Promise((later) => setTimeout(later, 5))
  assert.equal(draw.mock.callCount(), 0, 'nothing drawn before their answer')
  rt.gpu.targetGrant = undefined
  settle()
  assert.equal((await capturing).length, 44 * 32 * 4)
})

test('a capture while another holds the engine is refused as ever, the kept image neither read nor moved', async (t) => {
  const { rt, frame, shown, draw } = await moving(t)
  await frame(40, 32)
  await frame(44, 32)
  await flushWebgpuPages(rt)
  const move = rt.views.main.displayMove
  rt.capture.capturing = true
  await assert.rejects(captureImage(rt, draw), /CAPTURE_NOT_READY/)
  rt.capture.capturing = false
  assert.equal(draw.mock.callCount(), 0)
  assert.equal(rt.views.main.displayMove, move, 'the drag goes on')
  assert.deepEqual(shown(), [40, 32])
})

test('a capture refused its size says so, never reading the kept image', async (t) => {
  const { rt, frame, draw } = await moving(t)
  await frame(40, 32)
  await frame(44, 32)
  await flushWebgpuPages(rt)
  // A frame that draws nothing of the size asked: on targets made aside, say.
  await assert.rejects(
    captureImage(rt, () => {}),
    /CAPTURE_NOT_READY/,
  )
  assert.equal(draw.mock.callCount(), 0)
})

test('the exact image a capture draws is a frame: stamped, the views beside it drawn first', async (t) => {
  const { rt, backend, frame, shown } = await movingBackend(t)
  try {
    const asking = t.mock.method(rt.vis.rootOffsets, 'askingCustomDepth', () => new Set([0]))
    await frame(40, 32)
    const stamp = rt.timing.mainImage
    const asked = asking.mock.callCount()
    rt.setup.viewport[0] = 44
    assert.equal((await backend.capture()).length, 44 * 32 * 4)
    assert.deepEqual(shown(), [44, 32])
    assert.notEqual(rt.timing.mainImage, stamp, 'the frame’s stamp')
    assert.ok(asking.mock.callCount() > asked, 'the custom depth drawn before it')
    asking.mock.restore()
  } finally {
    backend.dispose()
  }
})

test('a capture waits for what the device still answers: held on it, the frame would draw nothing', async (t) => {
  const { rt, frame, shown, draw } = await moving(t)
  await frame(40, 32)
  await frame(44, 32)
  let land = () => {}
  const landed = new Promise<void>((done) => (land = done))
  track(rt.gpu.device!, landed, true, 'a pipeline the frame waits for')
  let read = false
  const capturing = captureImage(rt, draw).then((pixels) => ((read = true), pixels))
  await new Promise((done) => setTimeout(done, 5))
  assert.equal(read, false, 'not while it compiles')
  land()
  assert.equal((await capturing).length, 44 * 32 * 4)
  assert.deepEqual(shown(), [44, 32])
})
