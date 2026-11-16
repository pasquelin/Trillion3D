// The terrain is a module, on by default, its module its one switch (`world.modules`): a world that
// says nothing of it makes its terrains as ever; off, a terrain or its grass asked for is refused
// before the family is fetched, naming how it is switched on; a world disposed refuses both, before
// and as their code arrives; a world that makes no terrain fetches nothing as its module starts and
// stops.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { terrain } from '../../api/terrainFamily.ts'
import { families } from '../../session/host/families.ts'
import { stateOf } from './terrain.ts'
import { createTerrain } from './terrainCode.ts'
import { moduleWorld, OPTIONS, familyLoads } from './terrainModule.fixture.ts'

test('a world that says nothing makes its terrain as ever: the module on, the family asked', async (t) => {
  const { world, modules, steps } = moduleWorld()
  assert.deepEqual(modules.page.state('terrain'), {
    enabled: true,
    by: 'default',
    parts: { grass: {} },
  })
  const loads = familyLoads(t)
  const land = await terrain.create(world, OPTIONS)
  assert.equal(loads.terrain.mock.callCount(), 1, 'its family asked once')
  assert.ok(land.parent === world.scene, 'in its scene')
  assert.equal(steps.size, 2, "its frame step and its world's terrain budget")
  assert.ok(stateOf(land).detach, 'bound to its world')
  land.dispose()
  assert.equal(steps.size, 0)
})

test('off, a terrain and its grass are refused by name before their family is asked', async (t) => {
  const { world, modules } = moduleWorld()
  modules.page.set('terrain', false)
  const loads = familyLoads(t)
  await assert.rejects(terrain.create(world, OPTIONS), {
    code: 'MODULE_OFF',
    message: /^A terrain asks the terrain module: .*world\.modules\.set\('terrain', true\)/,
  })
  const none = { layer: 'grass', varieties: [] }
  await assert.rejects(terrain.grass(world, new Group() as never, none), {
    code: 'MODULE_OFF',
    message: /^Terrain grass asks the terrain module:/,
  })
  modules.page.editor.set('terrain', false)
  modules.page.set('terrain', true)
  await assert.rejects(
    terrain.create(world, OPTIONS),
    {
      code: 'MODULE_OFF',
      message: /switched it off for its project: it is switched on in the editor/,
    },
    "the editor's off, which the page's word does not switch on",
  )
  assert.deepEqual([loads.terrain.mock.callCount(), loads.grass.mock.callCount()], [0, 0])
})

test('its grass part off, grass is refused before its family is asked, a terrain made', async (t) => {
  const { world, modules } = moduleWorld()
  modules.page.set('terrain', { grass: false })
  const loads = familyLoads(t)
  const land = await terrain.create(world, OPTIONS)
  assert.equal(land.isTerrain, true)
  await assert.rejects(terrain.grass(world, land, { layer: 'grass', varieties: [] }), {
    code: 'MODULE_OFF',
    message: /terrain module's part grass: .*world\.modules\.set\('terrain', \{ grass: true \}\)/,
  })
  assert.equal(loads.grass.mock.callCount(), 0, 'the grass family never asked')
  land.dispose()
})

test('its grass part switched off while the grass code arrives, grass is refused by the module', async (t) => {
  const { world, modules } = moduleWorld()
  const land = createTerrain(world, OPTIONS)
  let arrive = () => {}
  const code = families.terrainGrass.load()
  // The grass code's first download, which arrives once the part is switched off.
  const late = () => new Promise((wake) => (arrive = () => wake(code)))
  t.mock.method(families.terrainGrass, 'load', late as never)
  const grown = terrain.grass(world, land, { layer: 'grass', varieties: [] })
  modules.page.set('terrain', { grass: false })
  arrive()
  await assert.rejects(grown, { code: 'MODULE_OFF', message: /the terrain module's part grass/ })
  land.dispose()
})

test('a world disposed refuses a terrain and its grass before their family is asked', async (t) => {
  const { world, modules, scene, steps } = moduleWorld()
  modules.dispose()
  const loads = familyLoads(t)
  const gone = { code: 'MODULE_OFF', message: /the terrain module of a world disposed/ }
  await assert.rejects(terrain.create(world, OPTIONS), gone)
  const none = { layer: 'grass', varieties: [] }
  await assert.rejects(terrain.grass(world, new Group() as never, none), gone)
  assert.deepEqual([loads.terrain.mock.callCount(), loads.grass.mock.callCount()], [0, 0])
  assert.deepEqual([steps.size, scene.children.length], [0, 0], 'nothing bound to the world gone')
})

test('a world disposed while the terrain code arrives: refused as it arrives, nothing bound', async (t) => {
  const { world, modules, scene, steps } = moduleWorld()
  let arrive = () => {}
  const code = families.terrain.load()
  // The terrain code's download, which arrives once the world is disposed.
  const late = () => new Promise((wake) => (arrive = () => wake(code)))
  t.mock.method(families.terrain, 'load', late as never)
  const made = terrain.create(world, OPTIONS)
  modules.dispose()
  arrive()
  await assert.rejects(made, { code: 'MODULE_OFF', message: /of a world disposed/ })
  assert.deepEqual([steps.size, scene.children.length], [0, 0], 'nothing bound to the world gone')
})

test('a world that makes no terrain fetches nothing and holds nothing as its module starts and stops', (t) => {
  const loads = familyLoads(t)
  const { modules, steps } = moduleWorld()
  for (const on of [false, true, { grass: false }, false, true] as const)
    modules.page.set('terrain', on)
  modules.dispose()
  assert.deepEqual([loads.terrain.mock.callCount(), loads.grass.mock.callCount()], [0, 0])
  assert.equal(steps.size, 0)
})
