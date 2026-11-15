// A world's guides released by their module's stop (`worldParts.ts`, `worldGuidesOf`): the open
// session gives back its guide pass, and its next image is asked where it held one — so what was
// set aside goes with that image's submission, even where the set holds no guide to ask it. A world
// being disposed releases nothing there: its session's close gives it back. The session is a
// stand-in read where the world reads its open one (`runtime.explorer`), so no session opens.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { canvasOf } from '../../session/world/engineWorld.fixture.ts'
import { createWorld } from '../../session/world/world.ts'
import { worldPartsOf } from '../../session/world/session.ts'
import { anyGuideShown } from './guideSet.ts'
import { segment } from './guidesModule.fixture.ts'

/** A world on the kit's device whose open session is a stand-in: its engine answers whether it
 *  held a guide pass (`held`), and every release and frame asked of it is counted. */
function worldOf(t: TestContext) {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'error', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device })
  const told = { held: true, released: 0, frames: 0 }
  // What the stand-in answers; any other method does nothing, and it is no promise (`then`).
  const answers: Record<string | symbol, unknown> = {
    engine: { releaseGuides: () => (told.released++, told.held) },
    invalidate: () => void told.frames++,
    then: undefined,
  }
  const session = new Proxy({}, { get: (_, key) => (key in answers ? answers[key] : () => {}) })
  Object.defineProperty(worldPartsOf(world)!.runtime, 'explorer', { get: () => session })
  return { world, told }
}

test('the stop asks the next image where the session held a pass, the set holding no guide', (t) => {
  const { world, told } = worldOf(t)
  t.after(() => world.dispose())
  world.modules.set('guides', false)
  assert.deepEqual([told.released, told.frames], [1, 1], 'given back, and an image asked')
  world.modules.set('guides', true)
  told.held = false
  world.modules.set('guides', false)
  assert.deepEqual([told.released, told.frames], [2, 1], 'none held: no image asked')
})

test('a world being disposed leaves the release to its session’s close', (t) => {
  const { world, told } = worldOf(t)
  world.dispose()
  assert.equal(told.released, 0)
})

test("a world's own guides are its guides module's: switched off, it shows none of them", (t) => {
  const { world } = worldOf(t)
  t.after(() => world.dispose())
  world.guides.lines({ positions: segment })
  world.modules.set('guides', false)
  assert.equal(anyGuideShown(world.guides), false)
  world.modules.set('guides', true)
  assert.equal(anyGuideShown(world.guides), true)
})
