// An image asked while a capture draws aside is held, owed to the first frame after it
// (`render.ts`): only the capture's own images are drawn, each allowed for its render alone, never
// across a wait of the capture, where an image asked would be drawn into the capture's view; an
// image of a closed session is refused as ever. On the quad's runtime.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { captureAside, renderForCapture } from './captureAside.ts'

const SIZE = { width: 16, height: 16 }

/** A few turns of the event loop: the capture's prologue and its first image meanwhile. */
async function turns() {
  for (let k = 0; k < 20; k++) await new Promise((done) => setImmediate(done))
}

test('an image asked between two of a capture’s own images draws nothing, never into the capture’s view', async () => {
  const { rt } = await drawnQuad()
  const gate = createDeferred<void>()
  const drawing = captureAside(rt, SIZE, async () => {
    await renderForCapture(rt, camera())
    await gate.promise
  })
  await turns()
  const revision = rt.run.imageRevision
  renderWebgpuPages(rt, camera())
  assert.equal(rt.run.imageRevision, revision, 'held and owed: the capture’s image alone was drawn')
  gate.resolve()
  await drawing
})

test('an image asked of a closed session while a capture draws aside is refused as ever, never held', async () => {
  const closing = new AbortController()
  const { rt } = await drawnQuad({ signal: closing.signal })
  const gate = createDeferred<void>()
  const drawing = captureAside(rt, SIZE, () => gate.promise)
  await turns()
  closing.abort()
  assert.throws(() => renderWebgpuPages(rt, camera()), { name: 'AbortError' })
  gate.resolve()
  await drawing.catch(() => undefined)
})
