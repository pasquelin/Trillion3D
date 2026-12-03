// "This display holds an image" is a fact of the display — what was last submitted into it
// (`displaySubmitted`) —, never of the frame being encoded: a frame dropped leaves it as it was,
// whether it was dropped before it composed (its cut held while the cluster tables are made again,
// targets not made, a selection that failed) or after (the translucent-shadow table awaited, a
// throw in the encode, a submit refused). A capture then answers the pixels the last flush read at
// the image in place before it looks at anything else, and a flush reads the display. Before, a
// dropped frame said the display held none: a capture drew a frame the page never asked for —
// refused `CAPTURE_NOT_READY` while the cut stayed held —, and a flush read nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawnQuad, awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { captureImage } from '../io/hostApi.ts'
import { flushWebgpuPages } from './flush.ts'
import { renderWebgpuPages } from './render.ts'
import { within } from '../../placement/append/classMove.fixture.ts'
import type { TestContext } from 'node:test'
import type { ViewCamera } from '../../camera/world.ts'

/** The quad drawn and read back, a draw for a capture counted, and its cut made to answer as one
 *  whose tables are being made again: none dispatched (`tablesHeld`). */
async function heldCut(t: TestContext) {
  const { rt } = await drawnQuad()
  const draw = t.mock.fn((seen: ViewCamera) => renderWebgpuPages(rt, seen))
  const hold = () => t.mock.method(rt.run.gpuSelection!, 'dispatch', () => undefined)
  return { rt, draw, hold }
}

test('a frame whose cut is held leaves the display holding the image before it: a capture answers the pixels the flush read, nothing drawn', async (t) => {
  const { rt, draw, hold } = await heldCut(t)
  const read = rt.capture.capturedPixels,
    revision = rt.run.imageRevision
  assert.equal(rt.capture.capturedRevision, revision, 'the image in place read back')
  const dispatch = hold()
  // Another view, so the frame is drawn, not held: its cut runs on none of the tables.
  renderWebgpuPages(rt, awayCamera())
  assert.ok(dispatch.mock.callCount() > 0, 'the cut was asked')
  assert.equal(rt.run.imageRevision, revision, 'dropped: no image submitted')
  assert.equal(rt.gpu.composedDisplay, rt.gpu.displayTexture, 'the display holds the image before')
  const pixels = await within(captureImage(rt, draw), 'the capture')
  assert.equal(pixels, read, 'the pixels read at the image in place')
  assert.equal(draw.mock.callCount(), 0, 'no frame drawn the page did not ask for')
})

test('a frame whose cut is held, the image before it not read yet: a flush reads the display, and a capture answers that read, nothing drawn', async (t) => {
  const { rt, draw, hold } = await heldCut(t)
  renderWebgpuPages(rt, awayCamera())
  await within(flushWebgpuPages(rt, { image: false }), 'the flush')
  const revision = rt.run.imageRevision
  assert.notEqual(rt.capture.capturedRevision, revision, 'not read back')
  hold()
  renderWebgpuPages(rt, camera())
  assert.equal(rt.run.imageRevision, revision, 'dropped: no image submitted')
  await within(flushWebgpuPages(rt), 'the flush after the dropped frame')
  assert.equal(rt.capture.capturedRevision, revision, 'the flush read the image the display holds')
  const read = rt.capture.capturedPixels
  assert.equal(read?.length, 32 * 32 * 4)
  assert.equal(await within(captureImage(rt, draw), 'the capture'), read)
  assert.equal(draw.mock.callCount(), 0)
})

test('a frame dropped after it composed — a throw in its encode — leaves the display as it was: what it composed is no image of the display, and a capture reads the image before, nothing drawn', async (t) => {
  const { rt, draw } = await heldCut(t)
  renderWebgpuPages(rt, awayCamera())
  await within(flushWebgpuPages(rt, { image: false }), 'the flush')
  const revision = rt.run.imageRevision,
    shown = rt.gpu.displayTexture
  const compose = t.mock.method(rt.gpu.deferred!, 'compose', () => {
    throw new Error('COMPOSE_FAILED')
  })
  assert.throws(() => renderWebgpuPages(rt, camera()), /COMPOSE_FAILED/)
  compose.mock.restore()
  assert.equal(rt.run.imageRevision, revision, 'dropped: no image submitted')
  assert.equal(rt.gpu.composingDisplay, undefined, 'what the frame composed went with it')
  assert.equal(rt.gpu.composedDisplay, shown, 'the display holds the image submitted before')
  const pixels = await within(captureImage(rt, draw), 'the capture')
  assert.equal(pixels?.length, 32 * 32 * 4)
  assert.equal(rt.capture.capturedRevision, revision, 'the image before, read')
  assert.equal(draw.mock.callCount(), 0)
})
