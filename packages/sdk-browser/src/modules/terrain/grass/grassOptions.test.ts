// What a terrain's grass is told, checked before anything grows: the reference's grass variety's
// defaults (`FGrassVariety`: 400 copies a 100 m², a jittered grid, 100 m cull distances, every
// weight, uniform scale 1, turned and aligned, shadowed), its layer by name or rank, and every field
// out of its range or of another kind refused by name; a model that cannot be copied refused as
// `object.instances` refuses it. Each write of heights, weights or holes counts one more on the
// components it meets, what grown grass reads to grow again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadedModel, meshLinks } from '../../../session/world/models/models.fixture.ts'
import { bareTerrain } from '../terrainFrame.fixture.ts'
import { checkedGrass, type GrassVariety } from './grassOptions.ts'

const LAYERS = [{ name: 'grass' }, { name: 'flowers' }]
const refused = { code: 'INVALID_GRASS' }

test('a variety takes the reference’s defaults, its grass its layer’s name and the world’s density', () => {
  const { loaded } = loadedModel(meshLinks(1))
  const grass = checkedGrass({ layer: 'flowers', varieties: [{ model: loaded }] }, LAYERS)
  assert.deepEqual(
    { ...grass, varieties: undefined },
    { layer: 1, name: 'flowers', varieties: undefined, enableDensityScaling: true },
  )
  assert.deepEqual(grass.varieties[0], {
    ...{ model: loaded, density: 400, useGrid: true, placementJitter: 1 },
    ...{ startCullDistance: 100, endCullDistance: 100, allowedDensityRange: [0, 1] },
    ...{ scaling: 'uniform', scaleX: [1, 1], scaleY: [1, 1], scaleZ: [1, 1] },
    ...{ randomRotation: true, alignToSurface: true, castShadow: true },
  })
  assert.equal(checkedGrass({ layer: 0, name: 'Meadow', varieties: [] }, LAYERS).name, 'Meadow')
})

test('a field out of its range is refused by name, before anything grows', () => {
  const { loaded } = loadedModel(meshLinks(1))
  const one = (variety: Partial<GrassVariety>) => () =>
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
  /** Refused as the grass's, its details naming `key`. */
  const named = (key: string) => (error: { code?: string; details?: object }) =>
    error.code === 'INVALID_GRASS' && Object.keys(error.details ?? {}).includes(key)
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
