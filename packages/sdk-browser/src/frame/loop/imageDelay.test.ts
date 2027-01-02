// A main image's time from its world's step to the canvas and to the device's answer
// (`imageDelay.ts`), on the quad's runtime paced through its slot (`slot.fixture.ts`): each frame's
// step is dated far back, so that each delay read names the step it was read from.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { slottedQuad } from './slot.fixture.ts'
import { createImageDelay, imageSent, stepPut, stepShown } from './imageDelay.ts'

/** How far back the test dates a frame's step, ms: past any time a test process has run. */
const AGE = 1e6

/** The frame drawn now on `rt` stepped `age` ms ago (`Engine.frameStepped`). */
const steppedAgo = (rt: WebgpuPagesRuntime, age: number) =>
  void (rt.run.delay.stepped = performance.now() - age)

/** That `ms` was read from a step `age` ms back: at least `age`, and no more than the test took. */
function readFrom(ms: number, age: number, since: number, what: string) {
  assert.ok(ms >= age && ms <= age + performance.now() - since, `${what}: ${ms} from ${age}`)
}

test("a paced image's time from its step is read as it goes on the canvas at its slot, never before", async () => {
  const { rt, tick } = await slottedQuad(4),
    since = performance.now()
  tick(0, false)
  steppedAgo(rt, AGE)
  renderWebgpuPages(rt, awayCamera())
  for (let k = 1; k < 4; k++) {
    tick(k, true)
    assert.ok(Number.isNaN(rt.run.delay.toCanvas), `not on the canvas at refresh ${k}`)
  }
  assert.equal(tick(4, true).length, 1, 'put on the canvas at refresh 4')
  readFrom(rt.run.delay.toCanvas, AGE, since, 'to the canvas')
  await rt.run.submittedDone
  readFrom(rt.run.delay.toDone, AGE, since, "to the device's answer")
})

test('the image owed at its slot reads its own step, the frame held behind it its own, on the canvas and on the device', async () => {
  // Each image on the canvas two ticks after its frame, a frame begun a tick after the one before:
  // the image of refresh 0 owed at refresh 2, the frame of refresh 1 holding its submit.
  const { rt, tick } = await slottedQuad(2),
    since = performance.now()
  tick(0, false)
  steppedAgo(rt, 2 * AGE)
  renderWebgpuPages(rt, awayCamera())
  await rt.run.submittedDone
  readFrom(rt.run.delay.toDone, 2 * AGE, since, 'the first image run')
  tick(1, false)
  steppedAgo(rt, AGE)
  renderWebgpuPages(rt, camera())
  assert.equal(tick(2, true).length, 1, 'the owed image put on the canvas at refresh 2')
  readFrom(rt.run.delay.toCanvas, 2 * AGE, since, 'the owed image')
  await rt.run.submittedDone
  readFrom(rt.run.delay.toDone, AGE, since, 'the held frame, sent behind it')
  assert.equal(tick(3, true).length, 1, "the held frame's image at its own slot")
  readFrom(rt.run.delay.toCanvas, AGE, since, "the held frame's image")
})

test('an image that waits for no slot reads its time to the canvas at its own submit', async () => {
  const { rt, tick } = await slottedQuad(0),
    since = performance.now()
  tick(0, false)
  steppedAgo(rt, AGE)
  renderWebgpuPages(rt, awayCamera())
  readFrom(rt.run.delay.toCanvas, AGE, since, 'with its frame')
  // A frame whose step is not known (drawn outside a session's frame) reads none.
  tick(1, false)
  renderWebgpuPages(rt, camera())
  assert.ok(Number.isNaN(rt.run.delay.toCanvas), 'no step, no time')
})

test("an image whose submit throws once the queue took it still files its step: the device's answer reads its own", async () => {
  const { rt, tick } = await slottedQuad(4),
    since = performance.now()
  // The submit's closing throws after the queue took the image (`closeSubmitted`, its readbacks).
  rt.vis.voxelSteps!.submitted = () => {
    throw new Error('readback failed')
  }
  tick(0, false)
  steppedAgo(rt, AGE)
  assert.throws(() => renderWebgpuPages(rt, awayCamera()), /readback failed/)
  await rt.run.submittedDone
  readFrom(rt.run.delay.toDone, AGE, since, "the device's answer")
})

test('an image is counted on the canvas once it is put there, never as it is composed: one composed and never sent counts none', () => {
  const d = createImageDelay()
  stepShown(d, true, false)
  assert.equal(d.put, 0, 'composed, its frame not sent (an abandoned frame)')
  imageSent(d, 1, false)
  assert.equal(d.put, 0, 'the queue took none')
  stepShown(d, true, false)
  imageSent(d, 2, true)
  assert.equal(d.put, 1, 'sent with its frame: on the canvas')
  stepShown(d, true, true)
  imageSent(d, 3, true)
  assert.equal(d.put, 1, 'paced: it waits for its slot')
  stepPut(d, 3)
  assert.equal(d.put, 2, 'put on at its slot')
  stepShown(d, false, false)
  imageSent(d, 4, true)
  assert.equal(d.put, 2, 'withheld: never on the canvas')
})
