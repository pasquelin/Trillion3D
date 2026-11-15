// A world's guides released by their module's stop (`worldParts.ts`, `worldGuidesOf`): the open
// session gives back its guide pass, and its next image is asked where it held one — so what was
// set aside goes with that image's submission, even where the set holds no guide to ask it. A world
// being disposed releases nothing there: its session's close gives it back. The session is a
// stand-in read where the world reads its open one (`runtime.explorer`), so no session opens.
import test from 'node:test'
import assert from 'node:assert/strict'
import { standInWorld } from '../../session/world/standInSession.fixture.ts'
import { anyGuideShown } from './guideSet.ts'
import { segment } from './guidesModule.fixture.ts'

test('the stop asks the next image where the session held a pass, the set holding no guide', (t) => {
  const { world, told } = standInWorld(t)
  t.after(() => world.dispose())
  world.modules.set('guides', false)
  assert.deepEqual([told.released, told.frames], [1, 1], 'given back, and an image asked')
  world.modules.set('guides', true)
  told.held = false
  world.modules.set('guides', false)
  assert.deepEqual([told.released, told.frames], [2, 1], 'none held: no image asked')
})

test('a world being disposed leaves the release to its session’s close', (t) => {
  const { world, told } = standInWorld(t)
  world.dispose()
  assert.equal(told.released, 0)
})

test("a world's own guides are its guides module's: switched off, it shows none of them", (t) => {
  const { world } = standInWorld(t)
  t.after(() => world.dispose())
  world.guides.lines({ positions: segment })
  world.modules.set('guides', false)
  assert.equal(anyGuideShown(world.guides), false)
  world.modules.set('guides', true)
  assert.equal(anyGuideShown(world.guides), true)
})
