// A capture reads the image the page shows (`readbackImage`): targets made again — swapped in, or
// made at once — that no frame composed into yet hold no image (`freshDisplay`), are never
// presented, and are never read either: the image last read back before they came, which the
// canvas keeps showing, answers for the image in place, as long as none was drawn since and it has
// the display's size; a display a frame composed into is read. Before, a frame that took new
// targets and composed nothing — its cut held while its tables are made again, a source joining —
// had its capture read the new display's zeros: the class move proof's black image between the old
// class and the new one, which no canvas showed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readbackImage } from './flush.ts'
import { createWebgpuCaptureState, forgetCapturedImage } from '../backend/state/capture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

/** A device every use of which throws, by this name: a read of the display. */
const unread = new Proxy(
  {},
  {
    get: () => {
      throw new Error('the display was read')
    },
  },
) as GPUDevice

/** The two pixels the last read gave, at image 3: the green quad. */
const shownPixels = () => new Uint8Array([32, 255, 32, 255, 32, 255, 32, 255])

/** A session at image 3 whose last read gave `shownPixels` there, then whose targets went
 *  (`forgetCapturedImage`): its display in place, `size`, composed into by a frame or not. */
function session(composed: boolean, size: [number, number] = [2, 1]) {
  const display = {},
    capture = createWebgpuCaptureState()
  capture.capturedPixels = shownPixels()
  capture.capturedRevision = 3
  forgetCapturedImage(capture, 3)
  const gpu = {
    displaySize: size,
    displayTexture: display,
    composedDisplay: composed ? display : undefined,
  }
  return { run: { imageRevision: 3, lost: false }, gpu, capture } as unknown as WebgpuPagesRuntime
}

test('targets that hold no image yet are never read: the image the canvas keeps showing answers for the image in place', async () => {
  const rt = session(false)
  assert.deepEqual(await readbackImage(rt, unread), shownPixels())
  assert.equal(rt.capture.capturedRevision, 3, 'answered for the image in place')
})

test('a display a frame composed into is read', async () => {
  await assert.rejects(readbackImage(session(true), unread), /the display was read/)
})

test('an image drawn since the targets came, or a display of another size, is no image they show: the display is read', async () => {
  const drawn = session(false)
  drawn.run.imageRevision = 4
  await assert.rejects(readbackImage(drawn, unread), /the display was read/)
  await assert.rejects(readbackImage(session(false, [3, 1]), unread), /the display was read/)
})
