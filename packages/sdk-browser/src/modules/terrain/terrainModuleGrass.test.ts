// The terrain module's part `grass`: switched alone, it releases and grows the grass alone, the
// module both; a grass whose terrain or node ends while it is released is never grown again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../../session/host/families.ts'
import { loadedModel, meshLinks } from '../../session/world/models/models.fixture.ts'
import { createGrass } from './grass/grassCode.ts'
import { createTerrain } from './terrainCode.ts'
import { moduleWorld, OPTIONS, written, built } from './terrainModule.fixture.ts'

// The terrain's family, as a page that made a terrain holds it: what grows on it reads its state
// there (`createGrass`), and a terrain declared while the module was off is built in the turn its
// start asks it.
await families.terrain.load()

test('its grass part switched alone releases and grows the grass alone; the module, both', () => {
  const { world, modules, steps, frame } = moduleWorld()
  const land = createTerrain(world, OPTIONS)
  written(land)
  const grass = createGrass(world, land, {
    layer: 'grass',
    varieties: [{ model: loadedModel(meshLinks(1)).loaded, density: 25, endCullDistance: 10 }],
  })
  frame(4)
  const grown = grass.instanceCount,
    levels = built(land)
  assert.ok(grown > 0, 'grown')
  assert.equal(steps.size, 3, "the terrain's step, its budget and the grass' step")
  modules.page.set('terrain', { grass: false })
  assert.equal(grass.instanceCount, 0, 'every copy let go')
  assert.equal(steps.size, 2, 'the grass alone stopped')
  assert.ok(grass.node.parent === land, 'its node kept under its terrain')
  frame(2)
  assert.deepEqual(built(land), levels, 'the terrain untouched')
  modules.page.set('terrain', true)
  frame(4)
  assert.equal(grass.instanceCount, grown, 'grown again')
  modules.page.set('terrain', false)
  assert.deepEqual([grass.instanceCount, steps.size], [0, 0], 'the module off: both let go')
  modules.page.set('terrain', true)
  frame(4)
  assert.equal(grass.instanceCount, grown, 'both again')
  grass.dispose()
  modules.page.set('terrain', { grass: false })
  modules.page.set('terrain', true)
  assert.equal(steps.size, 2, 'disposed, the grass never grows again')
  land.dispose()
  assert.equal(steps.size, 0)
})

test('a grass whose terrain or node ends while it is released is never grown again', () => {
  const { world, modules, steps } = moduleWorld()
  const variety = { model: loadedModel(meshLinks(1)).loaded, density: 25, endCullDistance: 10 }
  const land = createTerrain(world, OPTIONS)
  written(land)
  const ended = createGrass(world, land, { layer: 'grass', varieties: [variety] })
  const other = createTerrain(world, OPTIONS)
  written(other)
  const destroyed = createGrass(world, other, { layer: 'grass', varieties: [variety] })
  modules.page.set('terrain', { grass: false })
  land.dispose()
  destroyed.node.destroy()
  assert.equal(ended.node._alive, false, 'its terrain disposed: its node went with it')
  modules.page.set('terrain', true)
  assert.equal(steps.size, 2, "the other terrain's step and its budget: no grass grows again")
  other.dispose()
  assert.equal(steps.size, 0)
})
