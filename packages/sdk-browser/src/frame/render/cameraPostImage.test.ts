// An image is drawn in the context of the camera it is drawn from: the session's own for a camera
// with no post-process, the camera's settings over it for that image alone, the session's again
// once it is drawn — or once it failed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from './render.ts'

/** The contexts the image read its entry's signal in, as `rt.context` stood each time. */
function watched(rt: Awaited<ReturnType<typeof drawnQuad>>['rt']) {
  const seen: unknown[] = [],
    base = rt.context,
    { signal } = base
  Object.defineProperty(base, 'signal', {
    configurable: true,
    get: () => (seen.push(rt.context), signal),
  })
  return { seen, base }
}

test('an image is drawn in its camera’s context, the session’s own given back after it', async () => {
  const { rt } = await drawnQuad()
  const { seen, base } = watched(rt)
  const page = new Camera('perspective')
  const eye = Object.assign(camera(), { drawnFrom: page })
  renderWebgpuPages(rt, eye)
  assert.ok(
    seen.length > 0 && seen.every((context) => context === base),
    'no post-process: as ever',
  )
  page.postProcessSettings = { exposureBias: 2 }
  seen.length = 0
  renderWebgpuPages(rt, eye)
  assert.ok(seen.length > 0 && seen.every((context) => context !== base), 'the camera’s')
  assert.equal(rt.context, base, 'the session’s again once drawn')
  rt.run.lost = true
  assert.throws(() => renderWebgpuPages(rt, eye), /WEBGPU_LOST/)
  assert.equal(rt.context, base, 'and once the image failed')
})
