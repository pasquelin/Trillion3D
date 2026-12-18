// A grass variety of blades (`grassOptions.ts`): its own defaults, frozen (2500 blades a 100 m², 0.25
// to 0.6 m high), its fields refused by name as the copies', a field of copies among them and a field
// of blades among copies; a fade beginning past its end read as a sharp cut.
import test from 'node:test'
import assert from 'node:assert/strict'
import { loadedModel, meshLinks } from '../../../session/world/models/models.fixture.ts'
import { checkedGrass } from './grassOptions.ts'
import { LAYERS, named } from './grassOptions.fixture.ts'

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
