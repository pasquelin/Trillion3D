// What is asked of the engine while a capture draws aside waits for it, never refused
// (`captureDrawing`): an image asked meanwhile draws nothing and is owed, drawn by the first frame
// after; a flush and a read of the image wait it out, a flush whose settle a capture interrupted
// settles again, and the image read is the one settled after it; a page's capture waits for the
// slot. A wait past the most captures in a row is refused by name. On the quad's runtime, a
// capture held drawing until the test lets it end.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { createWebgpuCaptureState } from '../backend/state/capture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { captureAside } from './captureAside.ts'
import { CAPTURES_IN_A_ROW, captureDrawing, waitOutCaptures } from './captureSlot.ts'
import { captureColorView } from './colorCapture.ts'
import { captureImage } from './hostApi.ts'
import { captureSurfaceView } from './surfaceCapture.ts'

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

/** A capture drawing aside on `rt` until `end` is called, its end written in `order`. */
function holdCapture(rt: WebgpuPagesRuntime, order: string[] = []) {
  const gate = createDeferred<void>()
  const drawing = captureAside(rt, SIZE, () => gate.promise)
  return { drawing, end: () => (order.push('ended'), gate.resolve()) }
}

/** Each settle of a flush written in `order` (`settled`), at its step after the pose's
 *  (`bootstrapState.ensure`, which only a flush's settle asks once the session is open). */
function settles(t: TestContext, rt: WebgpuPagesRuntime, order: string[]) {
  const { bootstrapState } = rt.services
  const ensure = bootstrapState.ensure.bind(bootstrapState)
  t.mock.method(bootstrapState, 'ensure', () => (order.push('settled'), ensure()))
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

test('a flush asked while a capture draws aside waits for it, then settles and reads the image drawn after it', async (t) => {
  const { rt } = await quadAsked()
  const order: string[] = []
  settles(t, rt, order)
  const before = rt.run.imageRevision
  const { drawing, end } = holdCapture(rt, order)
  let flushed = false
  const flushing = flushWebgpuPages(rt).then(() => void (flushed = true))
  await turns()
  assert.equal(flushed, false, 'it waits for the capture')
  end()
  await Promise.all([drawing, flushing])
  assert.deepEqual(order, ['ended', 'settled'], 'the pose settled once it was over')
  assert.ok(rt.run.imageRevision > before, 'the image owed drawn after it')
  assert.equal(rt.capture.capturedRevision, rt.run.imageRevision, 'and read back')
})

/** How many images of the pose's settle were asked while a capture drew (`textureConverging` set
 *  then), the flag passed through to the run. */
function settleImagesWhileCapturing(rt: WebgpuPagesRuntime) {
  const seen = { count: 0 }
  let converging = rt.run.textureConverging
  Object.defineProperty(rt.run, 'textureConverging', {
    get: () => converging,
    set(next: boolean) {
      if (next && rt.capture.capturing) seen.count++
      converging = next
    },
  })
  return seen
}

/** A flush whose settle a capture interrupts at the step `begins` mocks: it asks no image of the
 *  settle while the capture draws, settles again once it is over, and reads the image of that
 *  settle, no settle flag left. */
async function interrupted(
  t: TestContext,
  begins: (rt: WebgpuPagesRuntime, begin: () => void) => void,
) {
  const { rt } = await quadAsked()
  const order: string[] = []
  settles(t, rt, order)
  const whileCapturing = settleImagesWhileCapturing(rt)
  let held: ReturnType<typeof holdCapture> | undefined
  begins(rt, () => void (held ??= holdCapture(rt, order)))
  let flushed = false
  const flushing = flushWebgpuPages(rt).then(() => void (flushed = true))
  await turns()
  assert.ok(held, 'a capture drawing aside began within the flush')
  assert.equal(flushed, false, 'the flush waits for it')
  held.end()
  await Promise.all([held.drawing, flushing])
  assert.deepEqual(order, ['settled', 'ended', 'settled'], 'settled again once it was over')
  assert.equal(rt.capture.capturedRevision, rt.run.imageRevision, 'the image settled after it read')
  assert.equal(whileCapturing.count, 0, 'no image of the settle asked while the capture drew')
  assert.equal(rt.run.textureConverging, false, 'nothing drawn after it sees the settle’s flag')
}

test('a flush whose pose settle starts a capture settles again once it is over, then reads the image', (t) =>
  // A capture begins as the pose settles, before its image of the clusters owed (`settlePose`).
  interrupted(t, (rt, begin) => t.mock.method(rt.services, 'clustersOwed', () => (begin(), true))))

test('a flush whose last readback starts a capture settles again once it is over, then reads the image', (t) =>
  interrupted(t, (rt, begin) => {
    const selection = rt.run.gpuSelection!
    const settle = selection.flush.bind(selection)
    // A capture that the flush's own image made due takes the slot as the cut's readback settles.
    t.mock.method(selection, 'flush', () => (begin(), settle()))
  }))

test('a wait that a capture begun again at each image would hold for ever is refused by name past the most in a row', async () => {
  const capture = createWebgpuCaptureState()
  let begun = 0
  const again = () => void ((capture.drawing = Promise.resolve()), begun++)
  again()
  await assert.rejects(waitOutCaptures(capture, again), /^Error: CAPTURES_UNENDING/)
  assert.equal(begun, CAPTURES_IN_A_ROW + 1, 'each waited out up to the bound, none past it')
})

test('a page capture asked while another draws aside waits for it, never refused, then draws its own', async () => {
  const { rt } = await quadAsked()
  const first = holdCapture(rt)
  let drawn = false
  const color = captureColorView(rt, camera(), SIZE).then((pixels) => ((drawn = true), pixels))
  await turns()
  assert.equal(drawn, false, 'it waits for the slot')
  first.end()
  await first.drawing
  assert.equal((await color).length, SIZE.width * SIZE.height * 4, 'its own image read')
  const second = holdCapture(rt)
  const surface = captureSurfaceView(rt, camera(), SIZE)
  await turns()
  second.end()
  await second.drawing
  const taken = await surface
  assert.equal(taken.width, SIZE.width, 'a surface capture waits alike')
  taken.dispose()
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
