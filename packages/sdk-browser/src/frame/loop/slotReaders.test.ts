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
import { holding, regime, settled, slottedQuad } from './slot.fixture.ts'

test('a read of the display colour while a frame holds its submit sends it first, the image owed drawn aside before its work and put on the canvas at its slot: the canvas never goes back', async () => {
  const { rt, tick, received, asides } = await holding()
  assert.equal(freshDisplay(rt), true)
  assert.ok(!holdsImage(rt), 'sent before the read')
  assert.deepEqual(received, ['held'], 'its work, the owed image on no canvas before its slot')
  assert.equal(tick(2, true).length, 1, 'the owed image on the canvas at its slot, refresh 2')
  assert.equal(tick(3, true).length, 1, 'its own image on the canvas at its slot, refresh 3')
  assert.deepEqual(
    settled(rt, asides),
    [{ destroyed: false }],
    'drawn aside, kept while frames hold submits',
  )
  regime(rt, false)
  assert.deepEqual(tick(4, true), [])
  assert.deepEqual(settled(rt, asides), [{ destroyed: true }], 'let go once they hold them no more')
})

test('a texture no door drew into for two ticks is let go while frames still hold their submits: one read leaves none held for as long as they do', async () => {
  const { rt, tick, asides } = await holding()
  freshDisplay(rt)
  assert.equal(tick(2, true).length, 1, 'the owed image on the canvas at its slot, refresh 2')
  assert.equal(tick(3, true).length, 1, 'its own image on the canvas at its slot, refresh 3')
  assert.deepEqual(settled(rt, asides), [{ destroyed: false }], 'kept two ticks past its present')
  assert.deepEqual(tick(4, true), [])
  assert.ok(rt.views.main.scale.holdsSubmits, 'frames still hold their submits')
  assert.deepEqual(settled(rt, asides), [{ destroyed: true }], 'let go the third')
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
  assert.deepEqual(settled(rt, asides), [{ destroyed: false }], 'both doors drew into one texture')
  assert.equal(tick(3, true).length, 1, 'the owed image on the canvas at its slot, refresh 3')
  regime(rt, false)
  assert.equal(tick(4, true).length, 1, 'its own image at its slot, refresh 4')
  assert.deepEqual(
    settled(rt, asides),
    [{ destroyed: true }],
    'let go once frames hold their submits no more',
  )
})

test('a page render drawn while a frame holds its submit shows its own image at once: the image owed, drawn aside, is left unshown, nothing put on after it', async () => {
  const { rt, tick, takes, asides } = await holding()
  renderWebgpuPages(rt, awayCamera())
  assert.equal(takes.length, 1, 'the page’s image on the canvas at once')
  assert.ok(!awaitsSlot(rt), 'nothing waits for its slot behind it')
  for (let k = 2; k <= 3; k++) assert.deepEqual(tick(k, true), [], `nothing at refresh ${k}`)
  assert.deepEqual(
    settled(rt, asides),
    [{ destroyed: false }],
    'the owed image drawn aside, left unshown',
  )
  regime(rt, false)
  assert.deepEqual(tick(4, true), [])
  assert.deepEqual(
    settled(rt, asides),
    [{ destroyed: true }],
    'let go once frames hold their submits no more',
  )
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
