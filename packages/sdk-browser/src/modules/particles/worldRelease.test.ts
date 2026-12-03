// A world's particles released by their module's stop (`worldParts.ts`, `worldParticlesOf`): the
// open session gives back what it holds of them, and its next image is asked only where it held
// some — none drew a particle where none was made. A world being disposed releases nothing there:
// its session's close gives them back, its held image dropped first. The session is a stand-in
// read where the world reads its open one (`runtime.explorer`), so no session opens on the kit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'

test('the stop asks the next image only where the session held particles', (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  world.modules.set('particles', false)
  assert.deepEqual([told.released, told.frames], [1, 1], 'given back, and drawn without them')
  world.modules.set('particles', true)
  told.held = false
  world.modules.set('particles', false)
  assert.deepEqual([told.released, told.frames], [2, 1], 'none held: no image asked')
})

test('a world being disposed leaves the release to its session’s close', (t) => {
  const { world, told } = standInWorld(t)
  world.dispose()
  assert.deepEqual([told.released, told.frames], [0, 0])
})
