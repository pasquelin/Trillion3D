// What reads or follows a paced image (`slot.ts`): a frame holding its submit for the last image's
// slot is sent before its display colour or its image is read, the image owed drawn aside to go on
// the canvas at its slot (`owedAside.ts`), the canvas never shown an image older than one it
// showed; a frame drawn into the display colour keeps its slot; an explicit render between two
// ticks is the newest image, the one still waiting dropped, nothing put on after it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { within } from '../../placement/append/classMove.fixture.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { placeMainView } from '../backend/state/persistentView.ts'
import { freshDisplay } from '../io/displayRead.ts'
import { captureImage } from '../io/hostApi.ts'
import { awaitsSlot, holdsImage, releaseHeld } from './slot.ts'
import { slottedQuad } from './slot.fixture.ts'

/** The quad paced two ticks a slot, its image owed at refresh 2 and the frame drawn at refresh 1
 *  holding its submit (`slot.test.ts`), its pace holding its frames' submits (`regime`):
 *  `received`, what the device takes from then on, a submit at a time — `canvas` where it puts an
 *  image on the canvas, `held` where it carries the held frame's work —, and `asides`, the textures
 *  the owed image is drawn aside into (`asidesOf`). */
async function holding() {
  const quad = await slottedQuad(2)
  regime(quad.rt, true)
  quad.tick(0, false)
  renderWebgpuPages(quad.rt, awayCamera())
  quad.tick(1, false)
  renderWebgpuPages(quad.rt, camera())
  assert.ok(holdsImage(quad.rt), 'the frame drawn at refresh 1 holds its submit')
  quad.takes.length = 0
  const received: string[] = [],
    part = quad.rt.run.owed!.part!,
    finish = part.finish.bind(part),
    { queue } = quad.rt.gpu.device!,
    submit = queue.submit.bind(queue)
  let held: GPUCommandBuffer | undefined,
    taken = 0
  part.finish = (descriptor?: GPUCommandBufferDescriptor) => (held = finish(descriptor))
  queue.submit = (buffers: Iterable<GPUCommandBuffer>) => {
    const list = Array.from(buffers),
      what = [quad.takes.length > taken ? 'canvas' : '', held && list.includes(held) ? 'held' : '']
    taken = quad.takes.length
    if (what.join('')) received.push(what.filter(Boolean).join(' '))
    submit(list)
  }
  return { ...quad, received, asides: asidesOf(quad.rt) }
}

/** The pace of `rt` holding its frames' submits (`ScaleControl.holdsSubmits`), or not. */
const regime = (rt: Awaited<ReturnType<typeof slottedQuad>>['rt'], holds: boolean) =>
  Object.defineProperty(rt.views.main.scale, 'holdsSubmits', { configurable: true, value: holds })

/** The textures the owed image is drawn aside into on `rt`'s device from now on (`owedAside.ts`),
 *  each with whether it was destroyed. */
function asidesOf(rt: Awaited<ReturnType<typeof slottedQuad>>['rt']) {
  const device = rt.gpu.device!,
    create = device.createTexture.bind(device),
    made: { destroyed: boolean }[] = []
  device.createTexture = (descriptor: GPUTextureDescriptor) => {
    const texture = create(descriptor)
    if (descriptor.label !== 'Trillion3D owed image') return texture
    const seen = { destroyed: false },
      destroy = texture.destroy.bind(texture)
    texture.destroy = () => ((seen.destroyed = true), destroy())
    made.push(seen)
    return texture
  }
  return made
}

test('a read of the display colour while a frame holds its submit sends it first, the image owed drawn aside before its work and put on the canvas at its slot: the canvas never goes back', async () => {
  const { rt, tick, received, asides } = await holding()
  assert.equal(freshDisplay(rt), true)
  assert.ok(!holdsImage(rt), 'sent before the read')
  assert.deepEqual(received, ['held'], 'its work, the owed image on no canvas before its slot')
  assert.equal(tick(2, true).length, 1, 'the owed image on the canvas at its slot, refresh 2')
  assert.equal(tick(3, true).length, 1, 'its own image on the canvas at its slot, refresh 3')
  assert.deepEqual(asides, [{ destroyed: false }], 'drawn aside, kept while frames hold submits')
  regime(rt, false)
  assert.deepEqual(tick(4, true), [])
  assert.deepEqual(asides, [{ destroyed: true }], 'let go once they hold them no more')
})

test('every door of a holding regime draws its owed image into one texture, let go once frames hold their submits no more', async () => {
  const { rt, tick, asides } = await holding()
  freshDisplay(rt)
  // The device ran both images: the loop begins a frame at refresh 2 (`deviceSaturated`).
  rt.run.gpuFramesInFlight = 0
  assert.equal(tick(2, false).length, 1, 'the owed image at refresh 2, the next owed at refresh 3')
  renderWebgpuPages(rt, awayCamera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 2 holds its submit')
  freshDisplay(rt)
  assert.ok(!holdsImage(rt), 'sent before the read')
  assert.deepEqual(asides, [{ destroyed: false }], 'both doors drew into one texture')
  assert.equal(tick(3, true).length, 1, 'the owed image on the canvas at its slot, refresh 3')
  regime(rt, false)
  assert.equal(tick(4, true).length, 1, 'its own image at its slot, refresh 4')
  assert.deepEqual(asides, [{ destroyed: true }], 'let go once frames hold their submits no more')
})

test('a page render drawn while a frame holds its submit shows its own image at once: the image owed, drawn aside, is left unshown, nothing put on after it', async () => {
  const { rt, tick, takes, asides } = await holding()
  renderWebgpuPages(rt, awayCamera())
  assert.equal(takes.length, 1, 'the page’s image on the canvas at once')
  assert.ok(!awaitsSlot(rt), 'nothing waits for its slot behind it')
  for (let k = 2; k <= 3; k++) assert.deepEqual(tick(k, true), [], `nothing at refresh ${k}`)
  assert.deepEqual(asides, [{ destroyed: false }], 'the owed image drawn aside, left unshown')
  regime(rt, false)
  assert.deepEqual(tick(4, true), [])
  assert.deepEqual(asides, [{ destroyed: true }], 'let go once frames hold their submits no more')
})

// A page's render between two ticks — its still view then held, or drawn — sends the held frame
// first at its door (`releaseHeld`, `../render/render.ts`), but draws the image owed aside rather
// than put it on the canvas a refresh early.
test('an image begun between two ticks while a frame holds its submit sends that frame first and draws the image owed aside: it goes on the canvas at its own slot, never at once', async () => {
  const { rt, tick, takes, received } = await holding()
  releaseHeld(rt)
  assert.ok(!holdsImage(rt), 'the held frame sent')
  assert.deepEqual(received, ['held'], 'its work alone, nothing on the canvas')
  assert.equal(takes.length, 0)
  assert.ok(Number.isFinite(rt.run.owed?.due), 'the image owed still waits for its slot')
  assert.equal(tick(2, true).length, 1, 'the owed image on the canvas at its slot, refresh 2')
  assert.equal(tick(3, true).length, 1, 'the held frame’s image at its slot, refresh 3')
})

test('a wait for pages while a frame holds its submit sends that frame first and draws the image owed aside, as a page render does: never on the canvas at once', async () => {
  const { rt, takes, received } = await holding()
  const flushing = flushWebgpuPages(rt, { image: false })
  // As the flush begins, before anything of it is awaited.
  assert.ok(!holdsImage(rt), 'the held frame sent')
  assert.deepEqual(received, ['held'], 'its work alone, nothing on the canvas')
  assert.equal(takes.length, 0)
  assert.ok(Number.isFinite(rt.run.owed?.due), 'the image owed still waits for its slot')
  await within(flushing, 'the flush')
})

// Two in a row, a frame drawn and held between them: the second image drawn aside goes into the
// texture the first went on the canvas from (`owedAside.ts`).
test('a second image drawn aside in a row goes on the canvas at its own slot, never taken for the one the canvas shows', async () => {
  const { rt, tick, takes } = await holding()
  releaseHeld(rt)
  assert.equal(tick(2, false).length, 1, 'the first image drawn aside on the canvas at refresh 2')
  renderWebgpuPages(rt, awayCamera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 2 holds its submit')
  takes.length = 0
  releaseHeld(rt)
  assert.ok(!holdsImage(rt), 'the held frame sent')
  assert.equal(takes.length, 0, 'nothing on the canvas')
  assert.equal(tick(3, true).length, 1, 'the second image drawn aside on the canvas at refresh 3')
  assert.equal(tick(4, true).length, 1, 'the frame drawn at refresh 2 on the canvas at refresh 4')
})

test('a capture of the image while a frame holds its submit reads that frame’s image, never the last one read', async () => {
  const { rt } = await holding()
  // The image read last, as a flush leaves it: of the revision the held frame has not moved yet.
  const last = new Uint8Array(4)
  rt.capture.capturedPixels = last
  rt.capture.capturedRevision = rt.run.imageRevision
  const pixels = await captureImage(rt, (view) => renderWebgpuPages(rt, view))
  assert.ok(!holdsImage(rt), 'sent before the read')
  assert.notEqual(pixels, last, 'the held frame’s image read')
})

test('a frame drawn into the display colour holds its submit for the last image’s slot and its own image goes on the canvas at its slot', async () => {
  // The main view at a rectangle of its canvas: its image is composed into the display colour,
  // which its present copies — the very texture the held frame composes into.
  const { rt, tick, takes } = await slottedQuad(2)
  placeMainView(rt, { x: 0, y: 0, width: 32, height: 32 })
  // What presents at a rectangle, compiled: the canvas then holds what it presented there.
  await rt.gpu.presenter!.preparePlaced()
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  tick(1, false)
  renderWebgpuPages(rt, camera())
  assert.ok(holdsImage(rt), 'held')
  takes.length = 0
  assert.equal(tick(2, true).length, 1, 'the owed image at refresh 2')
  assert.equal(tick(3, true).length, 1, 'its own image on the canvas at its slot, refresh 3')
})

test('an explicit render between two ticks shows at once and drops the image still waiting for its slot: nothing goes on the canvas after it', async () => {
  const { rt, tick, takes } = await slottedQuad(3)
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  assert.equal(takes.length, 0, 'waiting for refresh 3')
  // The page's own render, no tick between: shown as it is sent.
  renderWebgpuPages(rt, camera())
  assert.equal(takes.length, 1, 'the page’s image on the canvas at once')
  assert.ok(!awaitsSlot(rt), 'the image it follows waits no more')
  const revision = rt.run.imageRevision
  for (let k = 1; k <= 3; k++) assert.deepEqual(tick(k, true), [], `nothing at refresh ${k}`)
  assert.equal(rt.run.imageRevision, revision, 'nothing put on after it')
})
