// A terrain's varieties of blades in a world: none grows a copy on the CPU; each is held among the
// world's blades, which its sessions read (`EngineContext.grassBladesGate`) — its terrain, its
// layer and its fields, frozen —, at the world's grass density, which moves a factor and grows
// nothing; the grass disposed, its terrain disposed or its node destroyed lets them go. An image
// wants them while the terrain module and its part `grass` run and one is held
// (`grassBladesWanted`), never in a session no world opened.
import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../../../session/host/families.ts'
import { worldPartsOf } from '../../../session/world/session.ts'
import { loadedModel, meshLinks } from '../../../session/world/models/models.fixture.ts'
import { stateOf } from '../terrain.ts'
import { createTerrain } from '../terrainCode.ts'
import { moduleWorld, OPTIONS, written } from '../terrainModule.fixture.ts'
import { createGrass } from './grassCode.ts'
import { grassBladesWanted } from './wanted.ts'
import type { GrassBladesStore } from './bladesStore.ts'

// The terrain's family, as a page that made a terrain holds it: what grows on it reads its state
// there (`createGrass`).
await families.terrain.load()

/** A world of its own modules, a painted terrain in it, its blades as its sessions read them. */
function meadowWorld() {
  const at = moduleWorld()
  const land = createTerrain(at.world, OPTIONS)
  written(land)
  const store = at.modules.terrains.blades
  /** A session of the world, as the frame reads its context. */
  const rt = { context: { grassBladesGate: store } }
  return { ...at, land, store, wanted: () => grassBladesWanted(rt as never) }
}

/** What the GPU's code reads of each variety held: its terrain, layer and grass by name, height. */
const read = (store: GrassBladesStore) =>
  store.entries.map((e) => [e.land, e.layer, e.layerName, e.grass, e.variety.blades.height[1]])

test('a variety of blades grows no copy: it is held among the world’s blades, its fields frozen', () => {
  const { world, land, store, frame } = meadowWorld()
  const grass = createGrass(world, land, {
    layer: 'grass',
    name: 'meadow',
    varieties: [
      { blades: { height: [0.2, 0.4] } },
      { model: loadedModel(meshLinks(1)).loaded, density: 25, endCullDistance: 10 },
      { blades: {}, density: 400 },
    ],
  })
  frame(4)
  const copies = grass.instanceCount
  assert.ok(copies > 0, 'the variety of copies grows')
  const alone = createGrass(world, land, { layer: 0, varieties: [{ blades: {} }] })
  frame(4)
  assert.equal(alone.instanceCount, 0, 'blades alone: no copy')
  assert.deepEqual(read(store), [
    [land, 0, 'grass', 'meadow', 0.4],
    [land, 0, 'grass', 'meadow', 0.6],
    [land, 0, 'grass', 'grass', 0.6],
  ])
  assert.equal(store.entries[0]!.samples, stateOf(land).data, 'the samples its terrain holds')
  assert.deepEqual(
    store.entries.map((e) => [e.variety.rank, e.variety.density]),
    [
      [0, 2500],
      [2, 400],
      [0, 2500],
    ],
  )
  assert.ok(Object.isFrozen(store.entries[0]!.variety))
  const revision = store.revision
  grass.dispose()
  assert.deepEqual(read(store), [[land, 0, 'grass', 'grass', 0.6]], 'its grass’s let go')
  assert.ok(store.revision > revision, 'a change the GPU’s tables are built again from')
  grass.dispose()
  assert.equal(store.entries.length, 1, 'a second dispose lets nothing more go')
})

test('the grass’s terrain disposed, or its node destroyed, lets its blades go', () => {
  const { world, land, store } = meadowWorld()
  const destroyed = createGrass(world, land, { layer: 0, varieties: [{ blades: {} }] })
  createGrass(world, land, { layer: 0, varieties: [{ blades: {} }, { blades: {} }] })
  assert.equal(store.entries.length, 3)
  destroyed.node.destroy()
  assert.equal(store.entries.length, 2, 'its node destroyed')
  land.dispose()
  assert.equal(store.entries.length, 0, 'its terrain disposed')
})

test('the world’s grass density is a factor of the blades that scale with it, nothing grown again', () => {
  const { world, land, store, steps } = meadowWorld()
  const settings = worldPartsOf(world)!.switches.settings
  settings.set('grassDensityScale', 0.5, 'page')
  createGrass(world, land, {
    layer: 0,
    varieties: [{ blades: {} }, { blades: {}, enableDensityScaling: false }],
  })
  const hooks = steps.size
  assert.deepEqual(
    store.entries.map((e) => e.densityScale),
    [0.5, 1],
  )
  const revision = store.revision
  settings.set('grassDensityScale', 0.25, 'page')
  assert.deepEqual(
    store.entries.map((e) => e.densityScale),
    [0.25, 1],
  )
  assert.equal(store.revision, revision + 1)
  assert.equal(steps.size, hooks, 'no step more: nothing grows on the CPU')
})

test('an image wants the blades while the terrain module and its part `grass` run and one is held', () => {
  const { world, land, modules, wanted } = meadowWorld()
  assert.equal(wanted(), false, 'none held')
  const grass = createGrass(world, land, { layer: 0, varieties: [{ blades: {} }] })
  assert.equal(wanted(), true)
  modules.page.set('terrain', { grass: false })
  assert.equal(wanted(), false, 'its part `grass` off')
  modules.page.set('terrain', true)
  assert.equal(wanted(), true)
  modules.page.set('terrain', false)
  assert.equal(wanted(), false, 'the module off')
  modules.page.set('terrain', true)
  grass.dispose()
  assert.equal(wanted(), false, 'its grass disposed')
  assert.equal(grassBladesWanted({ context: {} } as never), false, 'a session no world opened')
})
