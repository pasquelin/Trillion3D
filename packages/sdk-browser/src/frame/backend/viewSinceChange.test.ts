// A view's histories follow a change by its own images only: the images another view draws in
// between move the session's count (`run.images`), never the history of the view that changed. What
// a view counts since its last change (`imagesSinceChange`), which its settling waits on — the
// reflections', the screen traces', the occlusion's —, is its own images, however many views the
// page draws beside it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { awayCamera, drawnQuad } from './drawnQuad.fixture.ts'
import { addWebgpuView, renderWebgpuView } from './state/persistentView.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { imagesSinceChange } from '../render/noiseFrame.ts'

// Mutant: the count read off the session's images (`run.images` for `run.viewImages` in `imagesSinceChange`),
// red — the main view counts the side view's images as its own.
test('a view counts its own images since its change, never those of a view drawn beside it', async () => {
  const { rt } = await drawnQuad()
  const { view: side } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  // The session's image numbers the main view took: an image of a step that moved the count.
  const own: number[] = []
  const main = async (step: () => unknown) => {
    const at = rt.run.images
    await step()
    for (let image = at; image < rt.run.images; image++) own.push(image)
  }
  // The main view turns, then draws beside a side view drawn every tick.
  await main(() => renderWebgpuPages(rt, awayCamera()))
  await main(() => flushWebgpuPages(rt))
  for (let tick = 0; tick < 3; tick++) {
    renderWebgpuView(rt, side, awayCamera(), 0)
    await main(() => renderWebgpuPages(rt, awayCamera()))
    await main(() => flushWebgpuPages(rt))
  }
  // The change, in the main view's own images, precedes the side view: the session's number too.
  const changedAt = rt.run.gate.hold.noise.changedAt
  const since = own.filter((image) => image >= changedAt).length
  assert.ok(since >= 3, 'the main view drew images after its change')
  assert.ok(
    rt.run.images - changedAt > since,
    'the side view drew images of the session in between',
  )
  assert.equal(imagesSinceChange(rt.run), since, 'the main view’s own images since its change')
})
