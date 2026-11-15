// The terrain is a module, on by default, its module its one switch (`world.modules`): off, a
// terrain or its grass asked for is refused before the family is fetched; switched off, every
// terrain of the world lets go of all it built and stays in the scene, declared; switched on again,
// it is built as a terrain made then is; its part `grass` switched alone releases and grows the
// grass alone; a saved scene read while it is off fetches nothing, is written back as read and is
// built at its start; a world that says nothing of it makes its terrains as ever.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { WaterExclusionVolume } from '../../../../sdk-core/src/world/object/waterExclusionVolume.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { PhysicsHeightField } from '../../../../sdk-core/src/physics/body/engine.ts'
import { terrain } from '../../api/terrainFamily.ts'
import { reportsIn } from '../../diagnostic/events/thrown.fixture.ts'
import { families } from '../../session/host/families.ts'
import { loadedModel, meshLinks } from '../../session/world/models/models.fixture.ts'
import { Scene } from '../../session/world/scene.ts'
import { registerWorld } from '../../session/world/session.ts'
import { worldSwitches } from '../../session/world/switches.ts'
import type { World } from '../../session/world/world.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createGrass } from './grass/grassCode.ts'
import { hills } from './terrain.fixture.ts'
import { stateOf, type Terrain } from './terrain.ts'
import { createTerrain } from './terrainCode.ts'

// The terrain's family, as a page that made a terrain holds it: what grows on it reads its state
// there (`createGrass`).
await families.terrain.load()

/** A world of its own modules over a scene of its own, its camera 3 m above `(8, 8)`, registered
 *  with the parts its terrains read (`worldPartsOf`); `frame` runs its frame steps, `steps` holds
 *  them. */
function moduleWorld() {
  const camera = new Camera('perspective', { fov: 50 })
  camera.position.set(8, 3, 8)
  const steps = new Set<() => void>()
  const scene = new Scene()
  const modules = createWorldModules({ canvas: {} as never, changed() {} })
  const world = {
    camera,
    canvas: { width: 800, height: 600, clientWidth: 800, clientHeight: 600 },
    pixelError: 1,
    scene,
    modules: modules.page,
    invalidate() {},
    beforeFrame: (step: () => void) => (steps.add(step), () => void steps.delete(step)),
  } as unknown as World
  const switches = worldSwitches({}, () => ({ explorer: null, invalidate() {} }), { last: null })
  const parts = {
    modules,
    switches,
    partition: { sources: [] },
    runtime: { modelDrawn: () => true },
    diagnostic: { notices: { say() {} } },
  } as never
  const access = { session: () => null, last: () => null, awaitPages: async () => {}, parts }
  registerWorld(world, access)
  const frame = (times = 1) => {
    for (let k = 0; k < times; k++) for (const step of [...steps]) step()
  }
  return { world, scene, modules, steps, frame }
}

/** A terrain of 2 × 2 components of 16 quads, its hills painted with one layer, half a metre a
 *  quad, solid. */
const OPTIONS = {
  components: [2, 2] as [number, number],
  grain: 16,
  quad: 0.5,
  heights: Float32Array.from({ length: 33 * 33 }, (_, k) => hills(k % 33, Math.floor(k / 33))),
  layers: [{ name: 'grass' }],
}

/** Writes into `land` a hole, raised samples and its layer painted everywhere. */
function written(land: Terrain) {
  land.writeHoles({ x: 3, z: 4, width: 2, depth: 1 }, [1, 1])
  land.writeHeights({ x: 10, z: 10, width: 3, depth: 1 }, [2, 2.5, 2])
  land.writeWeights(0, { x: 0, z: 0, width: 33, depth: 33 }, new Array(33 * 33).fill(1))
}

/** What `land` built: each held component's level, the positions of the level it wears, and its
 *  collider's height field; `null` where none is held. */
const built = (land: Terrain) =>
  stateOf(land).held.map((held) =>
    held
      ? {
          level: held.level,
          positions: Array.from(held.kept[held.level]!.lists.positions),
          collider: structuredClone((held.collider as Mesh).physics!.shape as PhysicsHeightField),
        }
      : null,
  )

/** Counts every call of the terrain's and the grass' family loads, each still made. */
const familyLoads = (t: TestContext) => ({
  terrain: t.mock.method(families.terrain, 'load'),
  grass: t.mock.method(families.terrainGrass, 'load'),
})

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

test('stopped, every terrain lets go of all it built and stays in the scene, declared', () => {
  const { world, scene, modules, steps, frame } = moduleWorld()
  const land = createTerrain(world, OPTIONS)
  const sign = new Group()
  land.add(sign)
  written(land)
  const events: boolean[] = []
  land.onStreaming(({ loaded }) => events.push(loaded))
  frame(4)
  assert.ok(stateOf(land).held.every((held) => held && held.level >= 0 && held.collider))
  assert.ok(land.children.length > 4, 'drawn, kept and solid meshes under it')
  modules.page.set('terrain', false)
  const state = stateOf(land)
  assert.equal(state.held.filter(Boolean).length, 0, 'no component held')
  assert.equal(land.children.length, 1, 'no mesh, keeper or collider left')
  assert.ok(land.children[0] === sign, "the page's child alone")
  assert.equal(steps.size, 0, 'no frame step, no budget')
  assert.ok(state.detach === null, 'bound to no world')
  assert.equal(events.filter((loaded) => !loaded).length, 4, 'each component told let go')
  assert.ok(land.parent === scene, 'its node in the scene')
  assert.equal(land.readHeights({ x: 10, z: 10, width: 3, depth: 1 }).join(), '2,2.5,2')
  frame(4)
  assert.equal(stateOf(land).held.filter(Boolean).length, 0, 'and nothing built while off')
  land.dispose()
  modules.page.set('terrain', true)
  assert.equal(steps.size, 0, 'disposed: never built again')
  assert.ok(stateOf(land).detach === null, 'bound to no world')
})

test('a streaming listener that throws as the module stops is reported, and every terrain is released', (t) => {
  const report = reportsIn(t)
  const { world, modules, steps, frame } = moduleWorld()
  const first = createTerrain(world, OPTIONS),
    second = createTerrain(world, OPTIONS)
  const thrown = new Error('a page’s listener')
  first.onStreaming(({ loaded }) => {
    if (!loaded) throw thrown
  })
  frame(4)
  modules.page.set('terrain', false)
  for (const land of [first, second]) {
    assert.equal(stateOf(land).held.filter(Boolean).length, 0, 'no component held')
    assert.ok(stateOf(land).detach === null, 'bound to no world')
  }
  assert.equal(steps.size, 0, 'no frame step, no budget')
  assert.equal(modules.page.state('terrain').enabled, false)
  assert.equal(report.reported.length, 4, "each of the first terrain's components' throw reported")
  assert.ok(report.reported.every((error) => error === thrown))
  modules.page.set('terrain', true)
  assert.equal(steps.size, 3, 'each terrain bound once again, and their one budget')
  for (const land of [first, second]) land.dispose()
})

test('a streaming listener that throws as the world ends lets the end go on', (t) => {
  const report = reportsIn(t)
  const { world, modules, frame } = moduleWorld()
  const first = createTerrain(world, OPTIONS),
    second = createTerrain(world, OPTIONS)
  first.onStreaming(() => {
    throw new Error('World disposed')
  })
  frame(4)
  report.reported.length = 0
  // What follows the modules' end in the world's (the session's, the device's) runs after this call.
  assert.doesNotThrow(() => modules.dispose())
  for (const land of [first, second])
    assert.ok(stateOf(land).detach === null, 'every terrain released')
  assert.equal(report.reported.length, 4, 'each throw reported')
})

test('started again, a terrain is built as one made then is: heights, levels and collision', () => {
  const again = moduleWorld()
  const land = createTerrain(again.world, OPTIONS)
  written(land)
  again.frame(4)
  again.modules.page.set('terrain', false)
  // A write while off is kept, and built at the start.
  land.writeHeights({ x: 20, z: 20, width: 2, depth: 1 }, [-1, -1.5])
  again.modules.page.set('terrain', true)
  assert.equal(again.steps.size, 2, 'its frame step and its budget again')
  again.frame(4)
  const direct = moduleWorld()
  const made = createTerrain(direct.world, OPTIONS)
  written(made)
  made.writeHeights({ x: 20, z: 20, width: 2, depth: 1 }, [-1, -1.5])
  direct.frame(4)
  const all = { x: 0, z: 0, width: 33, depth: 33 }
  assert.deepEqual(land.readHeights(all), made.readHeights(all), 'the same heights')
  assert.ok(built(made).every(Boolean), 'every component built')
  assert.deepEqual(built(land), built(made), 'the same levels, meshes and collision')
  for (const one of [land, made]) one.dispose()
})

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

test('a saved scene read while it is off fetches nothing, is written back as read, and is built at its start', async (t) => {
  const source = moduleWorld()
  const land = createTerrain(source.world, OPTIONS)
  land.name = 'hills'
  land.position.set(1, 2, 3)
  written(land)
  const sign = new Group()
  sign.name = 'sign'
  land.add(sign)
  const after = new Group()
  after.name = 'after'
  source.scene.add(after)
  source.frame(4)
  const saved = JSON.parse(JSON.stringify(source.scene.toJSON()))

  const off = moduleWorld()
  off.modules.page.set('terrain', false)
  const loads = familyLoads(t)
  await off.scene.fromJSON(saved)
  assert.equal(loads.terrain.mock.callCount(), 0, 'its family not asked')
  assert.equal('isTerrain' in off.scene.children[0], false, 'declared, not built')
  off.frame(2)
  const again = JSON.parse(JSON.stringify(off.scene.toJSON()))
  assert.deepEqual(again.children[0], saved.children[0], 'written back as it was read')
  const kind = (json: typeof saved) => json.materials[json.children[0].terrain.material].kind
  assert.equal(kind(again), kind(saved))

  off.modules.page.set('terrain', true)
  // Its family arrives, then the terrain stands in for the declared node.
  await new Promise((wake) => setImmediate(wake))
  assert.equal(loads.terrain.mock.callCount(), 1, 'its family asked at the start')
  const read = off.scene.children[0] as Terrain
  assert.equal(read.isTerrain, true, 'built')
  assert.deepEqual(
    off.scene.children.map(({ name }) => name),
    ['hills', 'after'],
    'where the declared node stood',
  )
  assert.deepEqual(read.position.toArray(), [1, 2, 3], 'its pose')
  assert.deepEqual(
    read.children.filter(({ name }) => name === 'sign').length,
    1,
    "the page's child moved under it",
  )
  const { material: worn, ...made } = read._saved()
  const { material: wore, ...was } = land._saved()
  assert.deepEqual(made, was, 'its heights, holes, weights and matter')
  assert.equal(worn.kind, wore.kind)
  off.frame(4)
  assert.deepEqual(built(read), built(land), 'built as the terrain it was saved from')
  for (const one of [land, read]) one.dispose()
})

test('a saved terrain read while it is off is refused as it is while it runs, the scene kept', async (t) => {
  const source = moduleWorld()
  const land = createTerrain(source.world, OPTIONS)
  const bad = JSON.parse(JSON.stringify(source.scene.toJSON()))
  bad.children[0].terrain.heights.pop()
  land.dispose()
  for (const on of [true, false]) {
    const reader = moduleWorld()
    reader.modules.page.set('terrain', on)
    const kept = new Group()
    kept.name = 'kept'
    reader.scene.add(kept)
    const loads = familyLoads(t)
    await assert.rejects(reader.scene.fromJSON(bad), {
      code: 'INVALID_TERRAIN',
      message: /1089 heights expected/,
    })
    assert.deepEqual(
      reader.scene.children.map(({ name }) => name),
      ['kept'],
      'the scene of before',
    )
    if (!on) assert.equal(loads.terrain.mock.callCount(), 0, 'off: its family not asked')
    t.mock.restoreAll()
  }
})

/** A saved scene of one terrain of `OPTIONS` and a group named `model` after it, its own world
 *  let go. */
function savedLand() {
  const source = moduleWorld()
  const land = createTerrain(source.world, OPTIONS)
  const model = new Group()
  model.name = 'model'
  source.scene.add(model)
  const saved = JSON.parse(JSON.stringify(source.scene.toJSON()))
  land.dispose()
  return saved
}

test('a terrain declared while it is off leaves with a read that fails and with a read again: its start asks the family for the one terrain left', async (t) => {
  const saved = savedLand()
  // The group a model whose load fails, which makes the whole read fail.
  const failing = structuredClone(saved)
  Object.assign(failing.children[1], { kind: 'model', model: { url: 'missing.json' } })
  const reader = moduleWorld()
  reader.modules.page.set('terrain', false)
  t.mock.method(reader.scene, 'load', async () => {
    throw new Error('no such model')
  })
  await assert.rejects(reader.scene.fromJSON(failing))
  assert.equal(reader.scene.children.length, 0, 'the scene as it was')
  await reader.scene.fromJSON(saved)
  await reader.scene.fromJSON(saved)
  const loads = familyLoads(t)
  reader.modules.page.set('terrain', true)
  await new Promise((wake) => setImmediate(wake))
  assert.equal(loads.terrain.mock.callCount(), 1, 'the family asked for the terrain held alone')
  assert.equal((reader.scene.children[0] as Partial<Terrain>).isTerrain, true, 'and it built')
  ;(reader.scene.children[0] as Terrain).dispose()
})

test('a terrain declared by a read still under way as its module starts is built once the read adds it', async (t) => {
  const saved = savedLand()
  // The group a model the test lets arrive: the read adds its nodes once it has.
  Object.assign(saved.children[1], { kind: 'model', model: { url: 'late.json' } })
  const reader = moduleWorld()
  reader.modules.page.set('terrain', false)
  let arrive = () => {}
  const late = () => new Promise((wake) => (arrive = () => wake(new Group())))
  const asked = t.mock.method(reader.scene, 'load', late as never)
  const reading = reader.scene.fromJSON(saved)
  // The terrain declared before the model is asked.
  for (let k = 0; k < 100 && !asked.mock.callCount(); k++)
    await new Promise((wake) => setImmediate(wake))
  assert.equal(asked.mock.callCount(), 1, 'the read under way')
  reader.modules.page.set('terrain', true)
  // The family arrives before the read adds the terrain.
  for (let k = 0; k < 4; k++) await new Promise((wake) => setImmediate(wake))
  arrive()
  await reading
  await new Promise((wake) => setImmediate(wake))
  const land = reader.scene.children[0] as Partial<Terrain>
  assert.equal(land.isTerrain, true, 'built once added')
  ;(land as Terrain).dispose()
})

test('a terrain built from one declared while it is off takes its body, and the read’s volumes name it', async (t) => {
  const source = moduleWorld()
  const land = createTerrain(source.world, OPTIONS)
  land.physics = { type: 'static', shape: { type: 'box', halfExtents: [8, 1, 8] } }
  const volume = new WaterExclusionVolume()
  volume.bodies = [land]
  source.scene.add(volume)
  const saved = JSON.parse(JSON.stringify(source.scene.toJSON()))
  land.dispose()
  const reader = moduleWorld()
  reader.modules.page.set('terrain', false)
  await reader.scene.fromJSON(saved)
  const loads = familyLoads(t)
  reader.modules.page.set('terrain', true)
  await new Promise((wake) => setImmediate(wake))
  assert.equal(loads.terrain.mock.callCount(), 1)
  const [read, named] = reader.scene.children as [Terrain, WaterExclusionVolume]
  assert.equal(read.isTerrain, true, 'built')
  assert.deepEqual(
    [read.physics?.type, read.physics?.shape?.type],
    ['static', 'box'],
    'the body it was saved with',
  )
  assert.equal(named.bodies.length, 1)
  assert.ok(named.bodies[0] === read, 'the volume names the terrain built')
  read.dispose()
})

test('a terrain declared while it is off and destroyed is forgotten: its start asks no family', async (t) => {
  const reader = moduleWorld()
  reader.modules.page.set('terrain', false)
  await reader.scene.fromJSON(savedLand())
  reader.scene.children[0].destroy()
  const loads = familyLoads(t)
  reader.modules.page.set('terrain', true)
  await new Promise((wake) => setImmediate(wake))
  assert.equal(loads.terrain.mock.callCount(), 0)
})

test('a terrain built and taken out by a read again leaves its world', async () => {
  const reader = moduleWorld()
  const land = createTerrain(reader.world, OPTIONS)
  reader.frame(2)
  assert.equal(reader.steps.size, 2)
  const empty = JSON.parse(JSON.stringify(moduleWorld().scene.toJSON()))
  await reader.scene.fromJSON(empty)
  assert.equal(reader.steps.size, 0, 'no frame step, no budget left')
  assert.ok(stateOf(land).detach === null, 'bound to no world')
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
