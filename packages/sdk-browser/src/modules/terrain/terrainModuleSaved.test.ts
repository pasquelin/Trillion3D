// A saved scene read while the terrain module is off: it fetches nothing, refuses an invalid terrain
// as a read while it runs does, is written back as read and is built at the module's start — once
// the read adds it, its body and the read's volumes following —; a declared terrain leaves its
// world as a terrain does, and a read again ends the terrains it takes out.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { WaterExclusionVolume } from '../../../../sdk-core/src/world/object/waterExclusionVolume.ts'
import { families } from '../../session/host/families.ts'
import { followVolumes } from '../../session/saved/read.ts'
import { stateOf, type Terrain } from './terrain.ts'
import { createTerrain } from './terrainCode.ts'
import {
  moduleWorld,
  OPTIONS,
  written,
  built,
  familyLoads,
  savedLand,
} from './terrainModule.fixture.ts'

// The terrain's family, as a page that made a terrain holds it: what grows on it reads its state
// there (`createGrass`), and a terrain declared while the module was off is built in the turn its
// start asks it.
await families.terrain.load()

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
  assert.equal((reader.scene.children[0] as Terrain).isTerrain, true, 'and it built')
  ;(reader.scene.children[0] as Terrain).dispose()
})

/** `reader`'s scene reading `saved`, the load of its model held open until `arrive`: returned once
 *  the load is asked (`asked`), the read under way (`reading`). */
async function heldRead(
  t: TestContext,
  reader: ReturnType<typeof moduleWorld>,
  saved: ReturnType<typeof savedLand>,
) {
  let arrive = () => {}
  const late = () => new Promise((wake) => (arrive = () => wake(new Group())))
  const asked = t.mock.method(reader.scene, 'load', late as never)
  const reading = reader.scene.fromJSON(saved)
  for (let k = 0; k < 100 && !asked.mock.callCount(); k++)
    await new Promise((wake) => setImmediate(wake))
  return { asked, reading, arrive: () => arrive() }
}

test('a terrain declared by a read still under way as its module starts is built once the read adds it', async (t) => {
  const saved = savedLand()
  // The group a model the test lets arrive: the read adds its nodes once it has.
  Object.assign(saved.children[1], { kind: 'model', model: { url: 'late.json' } })
  const reader = moduleWorld()
  reader.modules.page.set('terrain', false)
  // The terrain declared before the model is asked.
  const { asked, reading, arrive } = await heldRead(t, reader, saved)
  assert.equal(asked.mock.callCount(), 1, 'the read under way')
  reader.modules.page.set('terrain', true)
  // The family arrives before the read adds the terrain.
  for (let k = 0; k < 4; k++) await new Promise((wake) => setImmediate(wake))
  arrive()
  await reading
  await new Promise((wake) => setImmediate(wake))
  const land = reader.scene.children[0] as Terrain
  assert.equal(land.isTerrain, true, 'built once added')
  land.dispose()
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
  const declared = reader.scene.children[0] as unknown as { _stood: unknown }
  assert.equal(typeof declared._stood, 'function', 'declared, it follows the volume naming it')
  const loads = familyLoads(t)
  reader.modules.page.set('terrain', true)
  await new Promise((wake) => setImmediate(wake))
  assert.equal(loads.terrain.mock.callCount(), 1)
  assert.equal(declared._stood, null, 'told once, its follower and the volumes it held are let go')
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

test('a terrain declared, then built while a read again is under way, leaves with what the scene held', async (t) => {
  const reader = moduleWorld()
  reader.modules.page.set('terrain', false)
  await reader.scene.fromJSON(savedLand())
  // A scene of one model, whose load the test holds open.
  const next = savedLand()
  next.children = [Object.assign(next.children[1], { kind: 'model', model: { url: 'b.json' } })]
  const { reading, arrive } = await heldRead(t, reader, next)
  reader.modules.page.set('terrain', true)
  await new Promise((wake) => setImmediate(wake))
  const land = reader.scene.children[0] as Terrain
  assert.equal(land.isTerrain, true, 'built in its place while the read waits')
  arrive()
  await reading
  assert.deepEqual(
    reader.scene.children.map(({ name }) => name),
    ['model'],
    'the scene read alone',
  )
  assert.ok(stateOf(land).detach === null, 'the terrain of before left its world')
  assert.equal(reader.steps.size, 0, 'no frame step, no budget left')
})

test('a volume of the read naming a declared terrain follows the terrain built in its place', () => {
  type Stood = { _stood: ((land: Group) => void) | null }
  const named: Stood = { _stood: null },
    unnamed: Stood = { _stood: null }
  const volume = new WaterExclusionVolume(),
    other = new Group()
  volume.bodies = [other, named as never]
  // Its signature is the proof: the follower is made of the declared terrains and the volumes alone.
  followVolumes([named, unnamed] as never, [volume])
  assert.ok(unnamed._stood === null, 'a terrain no volume names follows nothing')
  const land = new Group()
  named._stood!(land)
  assert.equal(volume.bodies.length, 2)
  assert.ok(volume.bodies[0] === other && volume.bodies[1] === land, 'the terrain in its place')
})

test('a saved terrain whose loading range JSON wrote as null reads as one with no range, its module on and off', async () => {
  const saved = savedLand()
  saved.children[0].terrain.loadingRange = null
  for (const on of [true, false]) {
    const reader = moduleWorld()
    reader.modules.page.set('terrain', on)
    await reader.scene.fromJSON(saved)
    reader.modules.page.set('terrain', true)
    await new Promise((wake) => setImmediate(wake))
    const land = reader.scene.children[0] as Terrain
    assert.equal(land.isTerrain, true, on ? 'read' : 'declared, then built')
    assert.equal(land.loadingRange, Infinity)
    land.dispose()
  }
})
