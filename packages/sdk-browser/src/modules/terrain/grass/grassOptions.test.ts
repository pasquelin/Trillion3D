// What a terrain's grass is told, checked before anything grows: a grass variety's
// defaults (400 copies a 100 m², a jittered grid, 100 m cull distances, every
// weight, uniform scale 1, turned and aligned, shadowed), its layer by name or rank, and every field
// out of its range or of another kind refused by name; a model that cannot be copied refused as
// `object.instances` refuses it. A variety of blades its own defaults, frozen (2500 blades a
// 100 m², 0.25 to 0.6 m high), its fields refused by name as the others, a field of copies among
// them and a field of blades among copies. Each write of heights, weights or holes counts one more
// on the components it meets, what grown grass reads to grow again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadedModel, meshLinks } from '../../../session/world/models/models.fixture.ts'
import { bareTerrain } from '../terrainFrame.fixture.ts'
import { checkedGrass, writtenBlades, type ModelVariety } from './grassOptions.ts'
import { LAYERS, refused, named } from './grassOptions.fixture.ts'

test('a variety takes its defaults, its grass its layer’s name and the world’s density', () => {
  const { loaded } = loadedModel(meshLinks(1))
  const grass = checkedGrass({ layer: 'flowers', varieties: [{ model: loaded }] }, LAYERS)
  assert.deepEqual(
    { ...grass, varieties: undefined },
    { layer: 1, name: 'flowers', varieties: undefined, blades: [], enableDensityScaling: true },
  )
  assert.deepEqual(grass.varieties[0], {
    ...{ model: loaded, density: 400, useGrid: true, placementJitter: 1 },
    ...{ startCullDistance: 100, endCullDistance: 100, allowedDensityRange: [0, 1] },
    ...{ scaling: 'uniform', scaleX: [1, 1], scaleY: [1, 1], scaleZ: [1, 1] },
    ...{ randomRotation: true, alignToSurface: true, castShadow: true, rank: 0 },
  })
  assert.equal(checkedGrass({ layer: 0, name: 'Meadow', varieties: [] }, LAYERS).name, 'Meadow')
})

test('a field out of its range is refused by name, before anything grows', () => {
  const { loaded } = loadedModel(meshLinks(1))
  const one = (variety: Partial<ModelVariety>) => () =>
    checkedGrass({ layer: 0, varieties: [{ model: loaded, ...variety }] }, LAYERS)
  for (const bad of [
    { density: 1001 },
    { density: -1 },
    { density: Number.NaN },
    { placementJitter: 1.5 },
    { endCullDistance: Infinity },
    { startCullDistance: -2 },
    { allowedDensityRange: [1, 0] as const },
    { scaleY: [Number.NaN, 1] as const },
    { scaling: 'stretched' as never },
    { model: {} as never },
  ])
    assert.throws(one(bad), refused, JSON.stringify(bad))
  assert.throws(() => checkedGrass({ layer: 'rock', varieties: [] }, LAYERS), refused)
  assert.throws(() => checkedGrass({ layer: 2, varieties: [] }, LAYERS), refused)
  assert.throws(() => checkedGrass({ layer: 0, varieties: {} as never }, LAYERS), refused)
  const streamed = loadedModel(meshLinks(1), { partitions: [{}] }).loaded
  assert.throws(() => checkedGrass({ layer: 0, varieties: [{ model: streamed }] }, LAYERS), {
    code: 'INVALID_INSTANCES',
  })
})

test('a field of another kind is refused by name before it is read, never taken for another', () => {
  const { loaded } = loadedModel(meshLinks(1))
  for (const [key, value] of [
    ['scaleX', 5],
    ['scaleY', [1]],
    ['scaleZ', [1, 2, 3]],
    ['allowedDensityRange', {}],
    ['allowedDensityRange', true],
    ['useGrid', 'no'],
    ['randomRotation', 0],
    ['alignToSurface', 1],
    ['castShadow', 'yes'],
  ] as const) {
    const varieties = [{ model: loaded, [key]: value }] as never
    assert.throws(() => checkedGrass({ layer: 0, varieties }, LAYERS), named(key), `${key}`)
  }
  const grass = (options: object) => () =>
    checkedGrass({ layer: 0, varieties: [], ...options } as never, LAYERS)
  assert.throws(grass({ name: 7 }), named('name'))
  assert.throws(grass({ enableDensityScaling: 'yes' }), named('enableDensityScaling'))
  // A range is the grass's own: the page's list written later changes nothing.
  const scaleX: [number, number] = [1, 2]
  const held = checkedGrass({ layer: 0, varieties: [{ model: loaded, scaleX }] }, LAYERS)
  scaleX[1] = 9
  assert.deepEqual(held.varieties[0]!.scaleX, [1, 2])
})

test('a write counts one more on each component whose samples it meets, a border its neighbours’', () => {
  const { terrain, state } = bareTerrain({ components: [3, 2], grain: 16, layers: LAYERS })
  const counts = () => [...state.data.revisions]
  // The sample at (16, 0) is the first two components'.
  terrain.writeHeights({ x: 16, z: 0, width: 1, depth: 1 }, [1])
  assert.deepEqual(counts(), [1, 1, 0, 0, 0, 0])
  // Weights over (40, 16) to (48, 20): the third and the sixth component's, the corner (32, 16)
  // untouched.
  terrain.writeWeights(0, { x: 40, z: 16, width: 9, depth: 5 }, new Array(45).fill(1))
  assert.deepEqual(counts(), [1, 1, 1, 0, 0, 1])
  // A hole in quad (15, 15): its own component's alone, not its neighbours' sharing its corners.
  terrain.writeHoles({ x: 15, z: 15, width: 1, depth: 1 }, [1])
  assert.deepEqual(counts(), [2, 1, 1, 0, 0, 1])
  assert.equal(state.data.revision, 3, 'and the terrain one each')
  terrain.writeOffsets({ x: 0, z: 0, width: 1, depth: 1 }, [0.1, 0])
  assert.equal(state.data.revision, 3, 'an offset moves no grass: it stands on the grid')
})

test('a `null` height variation, as a JSON page writes it, takes the default and is copied as none', () => {
  const varieties = [{ blades: { heightVariation: null } } as never]
  const grass = checkedGrass({ layer: 0, varieties }, LAYERS)
  assert.deepEqual(grass.blades[0]!.blades.heightVariation, { scale: 25, amount: 0.3 })
  assert.equal(writtenBlades(varieties)[0]!.blades.heightVariation, undefined)
})

test('a `null` flag or height layer, as a JSON page writes it, takes the default: a variety read back as it was checked is taken again', () => {
  const flags = { castShadow: null, clearUnderObjects: null, tuftCards: null }
  const blades = { ...flags, enableDensityScaling: null, blades: { heightLayer: null } }
  const grass = checkedGrass(
    { layer: 0, enableDensityScaling: null, varieties: [blades] } as never,
    LAYERS,
  )
  const defaults = checkedGrass({ layer: 0, varieties: [{ blades: {} }] }, LAYERS)
  assert.deepEqual(grass, defaults)
  // The variety checked, its `heightLayer` `null` for none, through a page's JSON and back.
  const read = JSON.parse(JSON.stringify(defaults.blades[0]))
  assert.deepEqual(checkedGrass({ layer: 0, varieties: [read] }, LAYERS).blades, defaults.blades)
  const { loaded } = loadedModel(meshLinks(1))
  const copies = { model: loaded, useGrid: null, randomRotation: null, alignToSurface: null }
  const variety = { ...copies, castShadow: null } as never
  assert.deepEqual(
    checkedGrass({ layer: 0, varieties: [variety] }, LAYERS).varieties,
    checkedGrass({ layer: 0, varieties: [{ model: loaded }] }, LAYERS).varieties,
  )
})
