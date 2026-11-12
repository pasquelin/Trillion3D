// What is asked of the engine while a capture draws aside waits for it, never refused
// (`captureDrawing`): an image asked meanwhile draws nothing and is owed, drawn by the first frame
// after; a flush and a read of the image wait it out, then settle and read the image drawn after
// it. On the quad's runtime, a capture held drawing until the test lets it end.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { captureAside } from './captureAside.ts'
import { captureDrawing } from './captureSlot.ts'
import { captureImage } from './hostApi.ts'

const SIZE = { width: 16, height: 16 }

/** The quad drawn, the views it is asked to draw again for a capture (`captureDue`) written down,
 *  every cause still handed to its gate. */
async function quadAsked() {
  const { rt } = await drawnQuad()
  const due: number[] = []
  const { gate } = rt.run
  const changed = gate.resourcesChanged.bind(gate)
  Object.assign(gate, {
    resourcesChanged: (cause: number) => {
      if (cause === CAUSE.captureDue) due.push(cause)
      changed(cause)
    },
  })
  return { rt, due }
}

/** A capture drawing aside on `rt` until `end` is called. */
function holdCapture(rt: WebgpuPagesRuntime) {
  const gate = createDeferred<void>()
  const drawing = captureAside(rt, SIZE, () => gate.promise)
  return { drawing, end: () => gate.resolve() }
}

/** A few turns of the event loop: what does not wait for the capture settles meanwhile. */
async function turns() {
  for (let k = 0; k < 20; k++) await new Promise((done) => setImmediate(done))
}

test('a capture drawing aside is what is asked of the engine waits for: settled as it lets go, the views asked again first; none before nor after', async () => {
  const { rt, due } = await quadAsked()
  assert.equal(captureDrawing(rt.capture), undefined, 'none draws')
  const { drawing, end } = holdCapture(rt)
  const waited = captureDrawing(rt.capture)
  assert.ok(waited instanceof Promise, 'while it draws')
  assert.equal(rt.capture.slotWanted, true, 'the slot wanted: its release draws the views')
  end()
  await waited
  assert.deepEqual(due, [CAUSE.captureDue], 'the views asked again before the wait settles')
  assert.equal(captureDrawing(rt.capture), undefined, 'none after')
  await drawing
})

test('an image asked while a capture draws aside draws nothing and throws nothing; the first after it is drawn', async () => {
  const { rt, due } = await quadAsked()
  const { drawing, end } = holdCapture(rt)
  await turns()
  assert.doesNotThrow(() => renderWebgpuPages(rt, camera()), 'held, never refused')
  end()
  await drawing
  assert.deepEqual(due, [CAUSE.captureDue], 'owed: the views asked again as it let go')
  renderWebgpuPages(rt, camera())
  assert.equal(rt.run.frameHeld, false, 'the image owed is drawn, the camera still')
})

test('a flush asked while a capture draws aside waits for it, then reads the image drawn after it', async () => {
  const { rt } = await quadAsked()
  const before = rt.run.imageRevision
  const { drawing, end } = holdCapture(rt)
  let flushed = false
  const flushing = flushWebgpuPages(rt).then(() => void (flushed = true))
  await turns()
  assert.equal(flushed, false, 'it waits for the capture')
  end()
  await Promise.all([drawing, flushing])
  assert.ok(rt.run.imageRevision > before, 'the image owed drawn after it')
  assert.equal(rt.capture.capturedRevision, rt.run.imageRevision, 'and read back')
})

test('a flush whose own wait starts a capture waits for that one too before it reads the image', async (t: TestContext) => {
  const { rt } = await quadAsked()
  const selection = rt.run.gpuSelection!
  const settle = selection.flush.bind(selection)
  let held: ReturnType<typeof holdCapture> | undefined
  // A capture that the flush's own image made due takes the slot as the cut's readback settles.
  t.mock.method(selection, 'flush', () => ((held ??= holdCapture(rt)), settle()))
  let flushed = false
  const flushing = flushWebgpuPages(rt).then(() => void (flushed = true))
  await turns()
  assert.ok(held, 'a capture drawing aside began within the flush')
  assert.equal(flushed, false, 'the flush waits for it')
  held.end()
  await Promise.all([held.drawing, flushing])
  assert.equal(rt.capture.capturedRevision, rt.run.imageRevision, 'the image after it read back')
})

test('a read of the image asked while a capture draws aside waits for it and reads the image drawn after it', async () => {
  const { rt } = await quadAsked()
  // No image read back for the revision drawn: the read draws on the device.
  rt.capture.capturedRevision = -1
  const before = rt.run.imageRevision
  const { drawing, end } = holdCapture(rt)
  let read = false
  const reading = captureImage(rt, (at) => renderWebgpuPages(rt, at)).then((pixels) => {
    read = true
    return pixels
  })
  await turns()
  assert.equal(read, false, 'it waits for the capture, never refused for it')
  end()
  const [, pixels] = await Promise.all([drawing, reading])
  assert.equal(pixels.length, 32 * 32 * 4)
  assert.ok(rt.run.imageRevision > before, 'the image owed drawn after it, the one read')
})
