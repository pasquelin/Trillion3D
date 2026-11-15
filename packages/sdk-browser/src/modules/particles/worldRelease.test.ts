// A world's particles released by their module's stop (`worldParts.ts`, `worldParticlesOf`): the
// open session gives back what it holds of them, and its next image is asked only where it held
// some — none drew a particle where none was made. A world being disposed releases nothing there:
// its session's close gives them back, its held image dropped first. The session is a stand-in
// read where the world reads its open one (`runtime.explorer`), so no session opens on the kit.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { canvasOf } from '../../session/world/engineWorld.fixture.ts'
import { createWorld } from '../../session/world/world.ts'
import { worldPartsOf } from '../../session/world/session.ts'

/** A world on the kit's device whose open session is a stand-in: its engine answers whether it
 *  held particles (`held`), and every release and frame asked of it is counted; what else the
 *  world asks of it does nothing. */
function worldOf(t: TestContext) {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'error', () => {})
  installGpuGlobals()
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  const gpu = fakeDevice(BACKEND)
  const world = createWorld(canvasOf(gpu.device), { interactive: false, device: gpu.device })
  const told = { held: true, released: 0, frames: 0 }
  const engine = { releaseParticles: () => (told.released++, told.held) }
  const session = new Proxy(
    {},
    {
      get: (_, name) =>
        name === 'engine'
          ? engine
          : name === 'invalidate'
            ? () => void told.frames++
            : name === 'then'
              ? undefined
              : () => undefined,
    },
  )
  Object.defineProperty(worldPartsOf(world)!.runtime, 'explorer', { get: () => session })
  return { world, told }
}

test('the stop asks the next image only where the session held particles', (t) => {
  const { world, told } = worldOf(t)
  t.after(() => world.dispose())
  world.modules.set('particles', false)
  assert.deepEqual([told.released, told.frames], [1, 1], 'given back, and drawn without them')
  world.modules.set('particles', true)
  told.held = false
  world.modules.set('particles', false)
  assert.deepEqual([told.released, told.frames], [2, 1], 'none held: no image asked')
})

test('a world being disposed leaves the release to its session’s close', (t) => {
  const { world, told } = worldOf(t)
  world.dispose()
  assert.deepEqual([told.released, told.frames], [0, 0])
})
