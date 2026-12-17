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

const LAYERS = [{ name: 'grass' }, { name: 'flowers' }]
const refused = { code: 'INVALID_GRASS' }
/** Refused as the grass's, its details naming `key`. */
const named = (key: string) => (error: { code?: string; details?: object }) =>
  error.code === 'INVALID_GRASS' && Object.keys(error.details ?? {}).includes(key)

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

test('a variety of blades takes its defaults, frozen, its density following its grass’s unless it says', () => {
  const grass = checkedGrass({ layer: 0, varieties: [{ blades: {} }] }, LAYERS)
  assert.deepEqual(grass.varieties, [], 'no variety of copies')
  assert.deepEqual(grass.blades[0], {
    blades: {
      ...{ height: [0.25, 0.6], width: [0.004, 0.009], tipTaper: 0.8, bend: 0.35 },
      ...{ lean: 0.15, twist: 0.2, stiffness: 0.5, clumping: 0.5 },
      ...{ trampleHold: 2.5, trampleDuration: 5, trampleDepth: 0.5 },
      ...{ heightVariation: { scale: 25, amount: 0.3 }, heightLayer: null },
      ...{ rootColor: [0.03, 0.08, 0.012], tipColor: [0.22, 0.35, 0.045] },
      ...{ dryColor: [0.45, 0.36, 0.13], dryness: 0.1, drynessVariation: 0.3 },
      ...{ colorVariation: 0.15, groundTint: 0.6, roughness: 0.7, transmission: 0.5 },
      ...{ opacity: 0.6, shadowDistance: 30 },
    },
    ...{ density: 2500, startCullDistance: 60, endCullDistance: 100 },
    ...{ allowedDensityRange: [0, 1], castShadow: true, clearUnderObjects: true },
    ...{ groundCover: 0.85, nearCover: 0.6, tuftCards: false, enableDensityScaling: true, rank: 0 },
  })
  const held = grass.blades[0]!
  for (const frozen of [
    ...[held, held.blades, held.blades.height, held.blades.tipColor],
    held.blades.heightVariation,
  ])
    assert.ok(Object.isFrozen(frozen), 'what the GPU’s code reads never moves')
  const fixed = (enableDensityScaling?: boolean) =>
    checkedGrass(
      { layer: 0, enableDensityScaling: false, varieties: [{ blades: {}, enableDensityScaling }] },
      LAYERS,
    ).blades[0]!.enableDensityScaling
  assert.deepEqual([fixed(), fixed(true)], [false, true], 'its grass’s, unless it says')
  // Tufts far off by hand alone: off unless the variety says.
  const tufts = (tuftCards?: boolean) =>
    checkedGrass({ layer: 0, varieties: [{ blades: {}, tuftCards }] }, LAYERS).blades[0]!.tuftCards
  assert.deepEqual([tufts(), tufts(true), tufts(false)], [false, true, false])
  // A layer of the terrain whose weight multiplies the height, by its name or its rank.
  const mown = (heightLayer: string | number) =>
    checkedGrass({ layer: 0, varieties: [{ blades: { heightLayer } }] }, LAYERS).blades[0]!.blades
      .heightLayer
  assert.deepEqual([mown('flowers'), mown(0)], [1, 0])
  const most = checkedGrass({ layer: 0, varieties: [{ blades: {}, density: 500000 }] }, LAYERS)
  assert.equal(most.blades[0]!.density, 500000, 'up to 5000 blades a square metre')
})

test('varieties of copies and of blades go their own ways, each knowing its rank as the page wrote it', () => {
  const { loaded } = loadedModel(meshLinks(1))
  const grass = checkedGrass(
    {
      layer: 0,
      varieties: [{ blades: { bend: 0.1 } }, { model: loaded }, { blades: {}, density: 10 }],
    },
    LAYERS,
  )
  assert.deepEqual(
    grass.varieties.map((v) => [v.model, v.rank]),
    [[loaded, 1]],
  )
  assert.deepEqual(
    grass.blades.map((v) => [v.blades.bend, v.density, v.rank]),
    [
      [0.1, 2500, 0],
      [0.35, 10, 2],
    ],
  )
})

test('a field of blades out of its range, of another kind or of a variety of copies is refused by name', () => {
  const { loaded } = loadedModel(meshLinks(1))
  const variety = (fields: object) => () =>
    checkedGrass({ layer: 0, varieties: [{ blades: {}, ...fields } as never] }, LAYERS)
  const blade = (fields: object) => variety({ blades: fields })
  for (const [key, value] of [
    ['height', [0.5, 0.2]],
    ['height', [-0.1, 0.2]],
    ['width', 0.01],
    ['width', [0.01]],
    ['bend', 1.5],
    ['stiffness', -0.1],
    ['trampleHold', 9],
    ['trampleDepth', 1.1],
    ['colorVariation', Number.NaN],
    ['groundTint', '0.5'],
    ['roughness', 2],
    ['transmission', -1],
    ['opacity', 1.01],
    ['clumping', Infinity],
    ['shadowDistance', -5],
    ['shadowDistance', Infinity],
    ['rootColor', [0.1, 0.2]],
    ['rootColor', [0.1, 0.2, 1.5]],
    ['tipColor', [0.1, Number.NaN, 0.2]],
    ['tipColor', 'green'],
    ['dryColor', [0.5, 0.4]],
    ['tipTaper', 1.2],
    ['lean', -0.5],
    ['twist', '0.2'],
    ['dryness', 2],
    ['drynessVariation', Number.NaN],
    ['heightVariation', 25],
    ['heightVariation', { scale: 25 }],
    ['heightVariation', { scale: -1, amount: 0.3 }],
    ['heightVariation', { scale: 0, amount: 0.3 }],
    ['heightVariation', { scale: Infinity, amount: 0.3 }],
    ['heightVariation', { scale: 25, amount: 1.5 }],
    ['heightLayer', 'rock'],
    ['heightLayer', 2],
    ['heightLayer', 0.5],
    ['heightLayer', true],
  ] as const)
    assert.throws(blade({ [key]: value }), named(key), `${key} ${JSON.stringify(value)}`)
  for (const [key, value] of [
    ['density', 500001],
    ['density', -1],
    ['startCullDistance', -1],
    ['endCullDistance', Number.NaN],
    ['allowedDensityRange', [1, 0]],
    ['castShadow', 'yes'],
    ['clearUnderObjects', 'yes'],
    ['groundCover', -0.1],
    ['groundCover', 1.5],
    ['groundCover', '1'],
    ['nearCover', -0.1],
    ['nearCover', 1.5],
    ['nearCover', '1'],
    ['tuftCards', 'yes'],
    ['tuftCards', 1],
    ['enableDensityScaling', 1],
    ['blades', 'thin'],
    ['blades', [0.3]],
  ] as const)
    assert.throws(variety({ [key]: value }), named(key), `${key}`)
  // A field of copies in a variety of blades is refused by its name, and the other way about.
  for (const [key, value] of [
    ['model', loaded],
    ['useGrid', true],
    ['placementJitter', 0.5],
    ['scaling', 'free'],
    ['scaleX', [1, 2]],
    ['scaleY', [1, 2]],
    ['scaleZ', [1, 2]],
    ['randomRotation', false],
    ['alignToSurface', true],
  ] as const)
    assert.throws(variety({ [key]: value }), named(key), `${key} among blades`)
  for (const key of [
    'enableDensityScaling',
    'clearUnderObjects',
    'groundCover',
    'nearCover',
    'tuftCards',
    'blades',
  ] as const) {
    // `blades` given makes it a variety of blades: its model is the field refused.
    const refused = key === 'blades' ? 'model' : key
    const varieties = [
      {
        model: loaded,
        [key]: key === 'blades' ? {} : key === 'groundCover' || key === 'nearCover' ? 1 : true,
      },
    ] as never
    assert.throws(() => checkedGrass({ layer: 0, varieties }, LAYERS), named(refused), key)
  }
  // Its ranges and colours are the grass's own: the page's lists written later change nothing.
  const heightVariation = { scale: 10, amount: 0.5 }
  const height: [number, number] = [0.3, 0.5],
    tipColor: [number, number, number] = [0.2, 0.3, 0.1],
    allowedDensityRange: [number, number] = [0.2, 1]
  const held = checkedGrass(
    {
      layer: 0,
      varieties: [{ blades: { height, tipColor, heightVariation }, allowedDensityRange }],
    },
    LAYERS,
  ).blades[0]!
  height[1] = tipColor[0] = allowedDensityRange[0] = heightVariation.amount = 0.9
  assert.deepEqual(
    [held.blades.height, held.blades.tipColor, held.allowedDensityRange],
    [
      [0.3, 0.5],
      [0.2, 0.3, 0.1],
      [0.2, 1],
    ],
  )
  assert.deepEqual(held.blades.heightVariation, { scale: 10, amount: 0.5 })
})

test('a fade that begins past its end is read as its end, a sharp cut, in copies and in blades; one end given alone moves the start within it', () => {
  const { loaded } = loadedModel(meshLinks(1))
  const grass = (variety: object) =>
    checkedGrass({ layer: 0, varieties: [variety as never] }, LAYERS)
  const copies = (cull: object) => grass({ model: loaded, ...cull }).varieties[0]!
  const blades = (cull: object) => grass({ blades: {}, ...cull }).blades[0]!
  const ends = (v: { startCullDistance: number; endCullDistance: number }) => [
    v.startCullDistance,
    v.endCullDistance,
  ]
  // The defaults, an equal start and end, and an end given alone nearer than the start's default.
  assert.deepEqual(ends(copies({})), [100, 100])
  assert.deepEqual(ends(blades({})), [60, 100])
  assert.deepEqual(ends(copies({ startCullDistance: 70, endCullDistance: 70 })), [70, 70])
  assert.deepEqual(ends(copies({ endCullDistance: 10 })), [10, 10])
  assert.deepEqual(ends(blades({ endCullDistance: 40 })), [40, 40])
  assert.deepEqual(ends(blades({ endCullDistance: 0 })), [0, 0])
  assert.deepEqual(ends(blades({ endCullDistance: 80 })), [60, 80])
  // Two settings a form moves apart: a start past the end is the end, never a refusal.
  for (const v of [copies, blades]) {
    assert.deepEqual(ends(v({ startCullDistance: 80, endCullDistance: 50 })), [50, 50])
    assert.deepEqual(ends(v({ startCullDistance: 60, endCullDistance: 0 })), [0, 0], 'none drawn')
    assert.deepEqual(ends(v({ startCullDistance: 150 })), [100, 100], 'past the default end')
  }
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
