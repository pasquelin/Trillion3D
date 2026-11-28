// Each image the loop puts on the canvas is told by its own number, right after the submit that
// puts it there (`../../gpu/core/canvasRecord.ts` `followCanvasImages`), with the world's clock
// that counts it: with its frame where it waits for no slot, at its slot where it is paced, owed
// behind a frame holding its submit, drawn aside at a door, and put back after a frame dropped; one
// drawn outside the loop's frames by no number once the image before it was counted — never the
// one of the image it replaced —, else by the number the frame held empty before it left, which
// it takes. On the quad paced on a 120 Hz display (`slot.fixture.ts`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { abandonFrameEncoder } from '../render/encoder.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import type { ViewCamera } from '../../camera/world.ts'
import { stampMainImage } from '../prepare/timing.ts'
import { freshDisplay } from '../io/displayRead.ts'
import { followCanvasImages } from '../../gpu/core/canvasRecord.ts'
import { track } from '../../lighting/deferred/compileLedger.ts'
import { holdsImage } from './slot.ts'
import { regime, slottedQuad } from './slot.fixture.ts'

/** The quad paced `after` ticks a slot (`slottedQuad`), each number told on its canvas in `told`,
 *  and what counts it in `by`; `frame` draws a frame of the world — its stamp taken, then its main
 *  view seen by `seen` — and gives its image's number. */
async function toldQuad(t: TestContext, after: number) {
  const quad = await slottedQuad(after),
    told: number[] = [],
    by: unknown[] = []
  const hear = (image: number, counted?: object) => void (told.push(image), by.push(counted))
  t.after(followCanvasImages(quad.rt.gpu.presenter!.canvas, hear))
  const frame = (seen: ViewCamera) => {
    stampMainImage(quad.rt)
    const image = quad.rt.timing.mainImage
    renderWebgpuPages(quad.rt, seen)
    return image
  }
  return { ...quad, told, by, frame }
}

/** The device's answers land (the kit's device answers at once): no image reads as late. */
const answered = () => new Promise((done) => setImmediate(done))

test('an image that waits for no slot is told in its frame, as it goes on the canvas', async (t) => {
  const { rt, tick, told, by, frame } = await toldQuad(t, 0)
  tick(0, false)
  const image = frame(awayCamera())
  assert.deepEqual(told, [image])
  assert.deepEqual(by, [rt.timing.clock], 'counted by its world’s clock')
})

test('a paced image is told at its slot, one owed behind a held frame at its own, the held one at its own', async (t) => {
  const { rt, tick, told, frame } = await toldQuad(t, 2)
  tick(0, false)
  const first = frame(awayCamera())
  tick(1, false)
  const second = frame(camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  assert.deepEqual(told, [], 'none told in its frame: none went on the canvas there')
  tick(2, true)
  assert.deepEqual(told, [first], 'the owed image, as it goes on the canvas at refresh 2')
  await answered()
  tick(3, true)
  assert.deepEqual(told, [first, second], 'the held frame’s own, at its slot')
})

test('an owed image drawn aside at a door is told by its own number, the frame sent there by its own', async (t) => {
  const { rt, tick, told, frame } = await toldQuad(t, 2)
  regime(rt, true)
  tick(0, false)
  const first = frame(awayCamera())
  tick(1, false)
  const second = frame(camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  // A later frame of the world begins, its stamp taken; a read of the display is the door that
  // sends the frame held, the owed image drawn aside first.
  stampMainImage(rt)
  freshDisplay(rt)
  assert.ok(!holdsImage(rt), 'sent at the read')
  tick(2, true)
  await answered()
  tick(3, true)
  assert.deepEqual(told, [first, second], 'each its own number, never the later frame’s')
})

test('the image a frame dropped after taking the canvas texture puts back is told by its own number', async (t) => {
  const { rt, tick, told, frame } = await toldQuad(t, 0)
  tick(0, false)
  const image = frame(awayCamera())
  // A later frame begins, its stamp taken, takes the canvas's texture, and is dropped.
  stampMainImage(rt)
  rt.timing.frameEncoder = rt.gpu.device!.createCommandEncoder()
  const [width, height] = rt.gpu.displaySize
  rt.gpu.presenter!.targetView(width, height)
  abandonFrameEncoder(rt)
  assert.deepEqual(told, [image, image], 'the display put back there, never the dropped frame’s')
})

test('an image drawn outside the loop’s frames before a paced image’s slot is told by no number, never the one of the image it replaced', async (t) => {
  const { rt, tick, told, frame } = await toldQuad(t, 2)
  tick(0, false)
  const first = frame(awayCamera())
  assert.deepEqual(told, [], 'paced: waiting for its slot')
  await answered()
  // An explicit render — a flush, a page landed — draws the view again, no frame stamp taken: its
  // image goes on the canvas with it, the paced one never.
  renderWebgpuPages(rt, camera())
  assert.equal(told.length, 1, 'told as it goes on the canvas, with its render')
  assert.ok(!(told[0] >= 0), `by no image's number, never #${first}`)
  tick(1, false)
  tick(2, true)
  assert.equal(told.length, 1, 'the paced image never put on the canvas after it')
})

test('an image drawn outside the loop’s frames after a frame held empty is told by the number that frame left, which it takes', async (t) => {
  const { rt, tick, told, frame } = await toldQuad(t, 0)
  tick(0, false)
  frame(awayCamera())
  await answered()
  tick(1, false)
  // The next frame is held on a program the device still compiles: it draws no image, and leaves
  // its number to the next image drawn.
  let arrives!: () => void
  track(rt.gpu.device!, new Promise<void>((done) => (arrives = done)), true, 'a late program')
  const left = frame(awayCamera())
  assert.ok(rt.run.heldEmpty, 'held empty, on the program in flight')
  const before = told.length
  arrives()
  await answered()
  // An explicit render — a flush, a page landed — draws the view, no frame stamp taken.
  renderWebgpuPages(rt, camera())
  assert.deepEqual(told.slice(before), [left], 'told by the number its held frame left')
  assert.equal(rt.timing.clock.images, left + 1, 'counted: the next frame’s is the one after')
})
