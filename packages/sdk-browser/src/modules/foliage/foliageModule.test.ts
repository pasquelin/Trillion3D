// The foliage is a module, on by default: a world that says nothing draws its copies that scale with
// the density and places by its surfaces as it always did. Off, those copies are drawn none — as at
// a density of 0, the setting kept as written —, a model's surface read and the world's queries at
// once are refused (`MODULE_OFF`) before anything is fetched, and the stop lets go of the surfaces
// its models held; the start draws the copies again at the world's density. Copies that scale with
// none, and a model under no world's scene, are no part of it.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { FOLIAGE_MODULE } from '../../../../sdk-core/src/modules/foliage/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../../session/host/families.ts'
import { createWorldSettings } from '../../session/world/settings.ts'
import { registerWorld } from '../../session/world/session.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { worldSceneMethods } from '../../session/world/sceneMethods.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import type { WorldParts } from '../../session/world/worldParts.ts'
import type { Guides } from '../guides/engine.ts'
import { keptCopies } from '../../session/world/models/copyData.ts'
import { placedCopies } from '../../session/world/models/modelCopies.fixture.ts'
import { loadedModel, meshLinks } from '../../session/world/models/models.fixture.ts'
import { createFoliageLife } from './life/engine.ts'
import { refuseModuleOff } from '../../session/world/liveModuleState.ts'
import { heldSurface, modelSurface } from './modelSurface.ts'
import { copiesOf } from './surfaceCopies.fixture.ts'
import { served } from './surface.fixture.ts'

await families.modelCopies.load()

/** A world over the scene `scene` — its settings, its modules over the foliage's life, the models
 *  its scene holds (`held`) —, registered as a world is: its scene names it, and its word is its
 *  modules' (`world.modules`). */
function foliageWorld(t: TestContext, scene: object) {
  const settings = createWorldSettings()
  const held = new Set<LoadedModel>()
  const offBy = () => modules.page.state('foliage').by
  const life = createFoliageLife(
    settings,
    () => held,
    () => false,
    offBy,
  )
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, foliage: life })
  t.after(() => modules.dispose())
  const parts = { switches: { settings } } as unknown as WorldParts
  const access = { session: () => null, last: () => null, awaitPages: async () => {}, parts }
  registerWorld({ scene, modules: modules.page }, access)
  return { settings, held, modules }
}

test('the foliage module is on by default, with no part; the foliage’s settings are no module’s', () => {
  const { name, enabledByDefault, requires, parts } = FOLIAGE_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['foliage', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.foliage, undefined, 'the grass grows by the family too')
})

test('a call that needs the foliage is refused while it is off, naming how to switch it on', () => {
  assert.doesNotThrow(() => refuseModuleOff('model.surface()', 'foliage', undefined), 'no world')
  const off = { state: () => ({ enabled: false, by: 'page' as const, parts: {} }) }
  assert.throws(
    () => refuseModuleOff('model.surface()', 'foliage', off),
    (error: unknown) => {
      const { code, message } = error as { code: string; message: string }
      assert.equal(code, 'MODULE_OFF')
      assert.match(message, /world\.modules\.set\('foliage', true\)/)
      return true
    },
  )
})

test('off, the copies that scale with the density are drawn none and written again; on, drawn at the density; the others whatever it says', (t) => {
  const { copies: grass, models, rows, told } = placedCopies(8)
  const world = foliageWorld(t, grass.parent!)
  const drawn = () => [...rows.live.subarray(1, 9)]
  grass.enableDensityScaling = true
  models.pose(grass, true)
  assert.deepEqual(drawn(), Array(8).fill(1), 'on: every copy at a density of 1')
  told.length = 0
  world.modules.page.set('foliage', false)
  assert.deepEqual(told, [[0, 7]], 'the stop writes them again')
  models.pose(grass, true)
  assert.deepEqual(drawn(), Array(8).fill(0), 'off: none drawn')
  assert.equal(world.settings.get('foliageDensityScale'), 1, 'the setting kept as written')
  assert.equal(keptCopies(grass).kept(0), false, 'none kept for a query either')
  told.length = 0
  world.settings.set('foliageDensityScale', 0.5, 'page')
  assert.deepEqual(told, [], 'off: a new density writes none of them')
  world.settings.set('foliageDensityScale', 1, 'page')
  grass.enableDensityScaling = false
  models.pose(grass, true)
  assert.deepEqual(drawn(), Array(8).fill(1), 'a copy that scales with none draws whatever it says')
  grass.enableDensityScaling = true
  models.pose(grass, true)
  assert.deepEqual(drawn(), Array(8).fill(0), 'scaling with it again while off: none drawn')
  told.length = 0
  world.modules.page.set('foliage', true)
  assert.deepEqual(told, [[0, 7]], 'the start writes them again')
  models.pose(grass, true)
  assert.deepEqual(drawn(), Array(8).fill(1), 'back on: drawn at the density')
})

test('off, a model’s surface read is refused before anything is fetched; on again, read', async (t) => {
  const fetched = served(t)
  const { loaded } = loadedModel(meshLinks(1))
  const scene = new Object3D()
  scene.add(loaded)
  const world = foliageWorld(t, scene)
  world.modules.page.set('foliage', false)
  await assert.rejects(loaded.surface(), { code: 'MODULE_OFF' })
  assert.deepEqual(fetched, [], 'nothing fetched')
  assert.equal(families.modelSurface.arrived, false, 'its family never asked')
  world.modules.page.set('foliage', true)
  const surface = await loaded.surface()
  assert.ok(surface.indices.length > 0, 'read once it runs')
})

test('the stop lets go of the surfaces its models hold, read again once it runs', async (t) => {
  await families.modelSurface.load()
  const { copies, scene } = await copiesOf(t, 2)
  const world = foliageWorld(t, scene)
  world.held.add(copies)
  assert.ok(heldSurface(copies), 'held while it runs')
  world.modules.page.set('foliage', false)
  assert.equal(heldSurface(copies), undefined, 'let go at the stop')
  world.modules.page.set('foliage', true)
  await copies.surface()
  assert.ok(heldSurface(copies), 'read again')
})

/** The world's queries at once over `modules`, as the world makes them (`worldMethods`): whether the
 *  foliage runs is the modules' own word (`WorldModules.runs`). */
function queriesOver(modules: ReturnType<typeof createWorldModules>) {
  const runtime = {
    moveNamed: () => {},
    explorer: null,
    models: new Set<LoadedModel>(),
    opened: async () => false,
    leftBehind: () => undefined,
  }
  return worldSceneMethods(
    () => ({}) as never,
    {} as HTMLCanvasElement,
    () => null,
    runtime,
    () => undefined,
    {} as Guides,
    modules.page,
    () => modules.runs('foliage'),
  )
}

test('the world’s queries at once are refused while its foliage is off', (t) => {
  const world = foliageWorld(t, {})
  const methods = queriesOver(world.modules)
  const ray = new Ray(new Vector3(0, 10, 0), new Vector3(0, -1, 0))
  const box = { center: { x: 0, y: 0, z: 0 }, halfExtents: { x: 1, y: 1, z: 1 } }
  assert.equal(methods.raycastNow(ray), null, 'on: answered')
  world.modules.page.set('foliage', false)
  assert.throws(() => methods.raycastNow(ray), { code: 'MODULE_OFF' })
  assert.throws(() => methods.overlapNow(box), { code: 'MODULE_OFF' })
})

test('modules made with no foliage life refuse the queries at once all the same once it is off: one word', (t) => {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {} })
  t.after(() => modules.dispose())
  const methods = queriesOver(modules)
  const ray = new Ray(new Vector3(0, 10, 0), new Vector3(0, -1, 0))
  assert.equal(modules.runs('foliage'), true, 'on by default')
  assert.equal(methods.raycastNow(ray), null, 'on: answered')
  modules.page.set('foliage', false)
  assert.equal(modules.runs('foliage'), false)
  assert.throws(() => methods.raycastNow(ray), { code: 'MODULE_OFF' })
  modules.page.set('foliage', true)
  assert.equal(methods.raycastNow(ray), null, 'on again: answered')
})

test('switched off as a read lands, its stop not knowing the model yet: refused, nothing held', async (t) => {
  await families.modelSurface.load()
  served(t, { delay: 5 })
  const { loaded } = loadedModel(meshLinks(1))
  const scene = new Object3D()
  scene.add(loaded)
  const world = foliageWorld(t, scene)
  // The same read, asked first: the module switched off once it landed, before the read
  // `surface()` waits on goes on — the stop lets go of nothing, its models not read yet.
  const landed = modelSurface(loaded).then(() => world.modules.page.set('foliage', false))
  const reading = loaded.surface()
  await landed
  assert.equal(world.modules.page.state('foliage').enabled, false)
  await assert.rejects(reading, { code: 'MODULE_OFF' })
  assert.equal(heldSurface(loaded), undefined, 'the surface read let go')
})

test('a read the stop cuts short is refused by the stop’s own word, naming who switched it off', async (t) => {
  await families.modelSurface.load()
  served(t, { delay: 5 })
  const { loaded } = loadedModel(meshLinks(1))
  const scene = new Object3D()
  scene.add(loaded)
  const world = foliageWorld(t, scene)
  world.held.add(loaded)
  const reading = modelSurface(loaded)
  await new Promise((done) => setTimeout(done, 1))
  world.modules.page.set('foliage', false)
  await assert.rejects(reading, { code: 'MODULE_OFF', details: { module: 'foliage' } })
})
