// What reads or follows a paced image (`slot.ts`): a frame holding its submit for the last image's
// slot is sent before its display colour or its image is read, the image owed drawn aside to go on
// the canvas at its slot (`owedAside.ts`), the canvas never shown an image older than one it
// showed; a frame drawn into the display colour keeps its slot; an explicit render between two
// ticks is the newest image, the one still waiting dropped, nothing put on after it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { placeMainView } from '../backend/state/persistentView.ts'
import { freshDisplay } from '../io/displayRead.ts'
import { captureImage } from '../io/hostApi.ts'
import { awaitsSlot, holdsImage } from './slot.ts'
import { slottedQuad } from './slot.fixture.ts'

/** The quad paced two ticks a slot, its image owed at refresh 2 and the frame drawn at refresh 1
 *  holding its submit (`slot.test.ts`): `received`, what the device takes from then on, a submit
 *  at a time — `canvas` where it puts an image on the canvas, `held` where it carries the held
 *  frame's work. */
async function holding() {
  const quad = await slottedQuad(2)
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
  assert.deepEqual(asides, [{ destroyed: false }], 'the owed image drawn aside')
  assert.equal(tick(2, true).length, 1, 'the owed image on the canvas at its slot, refresh 2')
  assert.deepEqual(asides, [{ destroyed: true }], 'its texture let go once shown')
  assert.equal(tick(3, true).length, 1, 'its own image on the canvas at its slot, refresh 3')
})

test('a page render drawn while a frame holds its submit shows its own image at once: the image owed, drawn aside, is left unshown, its texture let go, nothing put on after it', async () => {
  const { rt, tick, takes, asides } = await holding()
  renderWebgpuPages(rt, awayCamera())
  assert.equal(takes.length, 1, 'the page’s image on the canvas at once')
  assert.ok(!awaitsSlot(rt), 'nothing waits for its slot behind it')
  assert.deepEqual(asides, [{ destroyed: true }], 'the owed image drawn aside, then let go')
  for (let k = 2; k <= 3; k++) assert.deepEqual(tick(k, true), [], `nothing at refresh ${k}`)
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
