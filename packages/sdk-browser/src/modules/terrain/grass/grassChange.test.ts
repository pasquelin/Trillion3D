// A variety of blades changed live (`TerrainGrass.setVariety`): its fields laid over those the page
// wrote, checked as at the grass's making, its entry among the world's blades given the new variety
// — the same entry, one more `revision` while it is held —, nothing grown again; every bad change
// refused by name, nothing changed. The varieties' defaults published read-only
// (`terrain.grassBladeDefaults`, `terrain.grassModelDefaults`) are those the checks fill in.
import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../../../session/host/families.ts'
import { loadedModel, meshLinks } from '../../../session/world/models/models.fixture.ts'
import { terrain } from '../../../api/terrainFamily.ts'
import { createTerrain } from '../terrainCode.ts'
import { moduleWorld, OPTIONS, written } from '../terrainModule.fixture.ts'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { createGrass } from './grassCode.ts'
import { checkedGrass } from './grassOptions.ts'
import {
  GRASS_BLADE_DEFAULTS,
  GRASS_MODEL_DEFAULTS,
  GRASS_MODEL_DENSITY_MOST,
} from './varietyDefaults.ts'

await families.terrain.load()

/** A world of its own modules, a painted terrain in it, a grass of a variety of blades at rank 0,
 *  one of copies at rank 1 and one of blades at rank 2, grown. */
function meadow() {
  const at = moduleWorld()
  const land = createTerrain(at.world, OPTIONS)
  written(land)
  const store = at.modules.terrains.blades
  const grass = createGrass(at.world, land, {
    layer: 'grass',
    varieties: [
      { blades: { height: [0.1, 0.2] } },
      { model: loadedModel(meshLinks(1)).loaded, density: 25, endCullDistance: 10 },
      { blades: { height: [0.3, 0.5], bend: 0.6 }, density: 400 },
    ],
  })
  at.frame(4)
  return { ...at, land, store, grass }
}

const refused = (key: string) => (error: { code?: string; details?: object }) =>
  error.code === 'INVALID_GRASS' && Object.keys(error.details ?? {}).includes(key)

test('a change lays its fields over the variety, the same entry holding it, nothing grown again', () => {
  const { store, grass, frame } = meadow()
  const entry = store.entries[1]!
  const copies = grass.instanceCount
  const revision = store.revision
  grass.setVariety(2, { density: 100, blades: { tipColor: [1, 0, 0] } })
  assert.equal(store.entries[1], entry, 'the same entry')
  assert.equal(store.revision, revision + 1, 'one change the GPU reads again')
  const v = entry.variety
  assert.deepEqual(
    [v.rank, v.density, v.blades.tipColor, v.blades.height, v.blades.bend],
    [2, 100, [1, 0, 0], [0.3, 0.5], 0.6],
    'the fields it gives changed, the page’s others kept',
  )
  assert.ok(Object.isFrozen(v) && Object.isFrozen(v.blades) && Object.isFrozen(v.blades.tipColor))
  assert.equal(store.entries[0]!.variety.blades.height[1], 0.2, 'the other variety untouched')
  assert.equal(grass.growing, false, 'nothing to grow')
  frame(2)
  assert.equal(grass.instanceCount, copies, 'the copies kept')
  // A field given as `undefined` goes back to its default; the next change starts from the last.
  grass.setVariety(2, { blades: { height: undefined } })
  assert.deepEqual(
    [entry.variety.blades.height, entry.variety.blades.tipColor, entry.variety.density],
    [GRASS_BLADE_DEFAULTS.blades.height, [1, 0, 0], 100],
  )
  // A nearer end alone brings the start to it, as at the making; a height layer named.
  grass.setVariety(0, { endCullDistance: 30, blades: { heightLayer: 'grass' } })
  const first = store.entries[0]!.variety
  assert.deepEqual([first.startCullDistance, first.endCullDistance], [30, 30])
  assert.equal(first.blades.heightLayer, 0)
  // The end drawn below the start, then to 0, as a form's two settings move: a sharp cut, none.
  grass.setVariety(0, { startCullDistance: 60, endCullDistance: 40 })
  assert.deepEqual([store.entries[0]!.variety.startCullDistance, first.endCullDistance], [40, 30])
  grass.setVariety(0, { endCullDistance: 0 })
  assert.equal(store.entries[0]!.variety.endCullDistance, 0, 'none drawn, never refused')
  grass.setVariety(0, { blades: { heightLayer: undefined } })
  assert.equal(store.entries[0]!.variety.blades.heightLayer, null, 'no height layer again')
})

test('a bad change is refused by name and changes nothing', () => {
  const { store, grass } = meadow()
  const before = store.entries.map((e) => e.variety)
  const revision = store.revision
  const bad: [number, object, string][] = [
    [1, { density: 10 }, 'index'],
    [3, {}, 'index'],
    [-1, {}, 'index'],
    [0.5, {}, 'index'],
    [0, { layer: 'grass' }, 'layer'],
    [0, { blades: 5 }, 'blades'],
    [0, { blades: { tipColor: [2, 0, 0] } }, 'tipColor'],
    [0, { blades: { heightLayer: 'rock' } }, 'heightLayer'],
    [0, { density: 600000 }, 'density'],
    [0, { startCullDistance: -1 }, 'startCullDistance'],
    [0, { useGrid: false }, 'useGrid'],
    [0, { castShadow: 'yes' }, 'castShadow'],
  ]
  for (const [index, changes, key] of bad)
    assert.throws(() => grass.setVariety(index, changes as never), refused(key), key)
  assert.throws(() => grass.setVariety(0, null as never), refused('changes'))
  assert.deepEqual(
    store.entries.map((e) => e.variety),
    before,
    'nothing changed',
  )
  assert.equal(store.revision, revision)
  grass.dispose()
  assert.throws(() => grass.setVariety(0, {}), refused('index'), 'a grass disposed')
})

test('a change while its grass does not grow is held when it grows again', () => {
  const { store, grass, modules } = meadow()
  modules.page.set('terrain', { grass: false })
  const revision = store.revision
  grass.setVariety(0, { blades: { dryness: 0.9 } })
  assert.equal(store.revision, revision, 'no change of the world’s blades: none held')
  modules.page.set('terrain', true)
  assert.equal(store.entries[0]!.variety.blades.dryness, 0.9)
})

test('a list or record the page writes into after giving it moves nothing it gave', () => {
  const at = moduleWorld()
  const land = createTerrain(at.world, OPTIONS)
  written(land)
  const store = at.modules.terrains.blades
  const tip: [number, number, number] = [0, 1, 0],
    variation = { scale: 4, amount: 0.5 },
    range: [number, number] = [0, 1]
  const grass = createGrass(at.world, land, {
    layer: 'grass',
    varieties: [
      { blades: { tipColor: tip, heightVariation: variation }, allowedDensityRange: range },
    ],
  })
  at.frame(4)
  // The page reuses what it gave as its buffers: out of range, then a value nobody asked for.
  tip[0] = 5
  variation.amount = 2
  range[0] = 3
  grass.setVariety(0, { density: 100 })
  const v = () => store.entries[0]!.variety
  assert.deepEqual(
    [v().blades.tipColor, v().blades.heightVariation, v().allowedDensityRange, v().density],
    [[0, 1, 0], { scale: 4, amount: 0.5 }, [0, 1], 100],
    'the variety written at the making kept, its own',
  )
  // A change's lists too: written into after, the next change keeps what was given.
  const dry: [number, number, number] = [0.5, 0.4, 0.3]
  grass.setVariety(0, { blades: { dryColor: dry } })
  dry[0] = 0.9
  grass.setVariety(0, { density: 200 })
  assert.deepEqual(v().blades.dryColor, [0.5, 0.4, 0.3])
})

test('a change giving a model, or a field it does not know holding a scene, is refused or left, never walked', () => {
  const at = moduleWorld()
  const land = createTerrain(at.world, OPTIONS)
  written(land)
  const store = at.modules.terrains.blades
  // A scene's object holds its parent and its children: walked down, it never ends.
  const scene = new Object3D()
  scene.add(new Object3D())
  const grass = createGrass(at.world, land, {
    layer: 'grass',
    varieties: [{ blades: { height: [0.1, 0.2] }, extra: scene } as never],
  })
  at.frame(4)
  const { loaded } = loadedModel(meshLinks(1))
  assert.throws(() => grass.setVariety(0, { model: loaded } as never), refused('model'))
  assert.throws(() => grass.setVariety(0, { model: scene } as never), refused('model'))
  grass.setVariety(0, { density: 100, extra: scene } as never)
  assert.equal(store.entries[0]!.variety.density, 100)
})

test('a height variation read by its accessors is kept by their values', () => {
  const at = moduleWorld()
  const land = createTerrain(at.world, OPTIONS)
  written(land)
  const store = at.modules.terrains.blades
  class Variation {
    get scale() {
      return 4
    }
    get amount() {
      return 0.5
    }
  }
  const grass = createGrass(at.world, land, {
    layer: 'grass',
    varieties: [{ blades: { heightVariation: new Variation() } }],
  })
  at.frame(4)
  grass.setVariety(0, { density: 100 })
  grass.setVariety(0, { blades: { heightVariation: new Variation() } })
  grass.setVariety(0, { density: 200 })
  assert.deepEqual(store.entries[0]!.variety.blades.heightVariation, { scale: 4, amount: 0.5 })
})

test('the published defaults are those a variety left at its defaults is checked as, frozen', () => {
  assert.equal(terrain.grassBladeDefaults, GRASS_BLADE_DEFAULTS)
  assert.equal(terrain.grassModelDefaults, GRASS_MODEL_DEFAULTS)
  const { loaded } = loadedModel(meshLinks(1))
  const grass = checkedGrass({ layer: 0, varieties: [{ blades: {} }, { model: loaded }] }, [
    { name: 'grass' },
  ])
  const D = GRASS_BLADE_DEFAULTS
  assert.deepEqual(grass.blades[0], { ...D, blades: { ...D.blades, heightLayer: null }, rank: 0 })
  assert.deepEqual(grass.varieties[0], { ...GRASS_MODEL_DEFAULTS, model: loaded, rank: 1 })
  for (const frozen of [
    ...[D, D.blades, D.blades.height, D.blades.width, D.blades.heightVariation],
    ...[D.blades.rootColor, D.blades.tipColor, D.blades.dryColor, D.allowedDensityRange],
    ...[
      GRASS_MODEL_DEFAULTS,
      GRASS_MODEL_DEFAULTS.scaleX,
      GRASS_MODEL_DEFAULTS.allowedDensityRange,
    ],
  ])
    assert.ok(Object.isFrozen(frozen), 'read-only to its lists')
})

test('the published ceiling of a variety of copies’ density is the one its check holds', () => {
  assert.equal(terrain.grassModelDensityMost, GRASS_MODEL_DENSITY_MOST)
  const { loaded } = loadedModel(meshLinks(1))
  const most = GRASS_MODEL_DENSITY_MOST
  const grass = checkedGrass({ layer: 0, varieties: [{ model: loaded, density: most }] }, [
    { name: 'grass' },
  ])
  assert.equal(grass.varieties[0]!.density, most, 'at the ceiling, kept')
  assert.throws(
    () =>
      checkedGrass({ layer: 0, varieties: [{ model: loaded, density: most * 1.001 }] }, [
        { name: 'grass' },
      ]),
    { code: 'INVALID_GRASS' },
    'past it, refused',
  )
})
