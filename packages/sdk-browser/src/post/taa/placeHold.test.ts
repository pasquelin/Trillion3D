// The pass that says which texels of a water's bed stay at their centre (`placeHoldWgsl.ts`, #1774): beside what is no water, and wherever a
// layer over the water begins, whatever it does to the scene. Under a layer all alike the bed moves as in the open, and a water that stands
// upright is water. Mutants, each red here: the layers known by their transmittance alone, the water by the height of its normal.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { REPROJECT_BITS } from './reprojectWgsl.ts'
import { HELD_BIT, SAMPLE_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { type HeldImage, heldTexels } from './placeHold.fixture.ts'

const { withPlace } = shaderRun<{ withPlace: (N: number[], place: number[]) => number[] }>(
  wgslProgram('', [SAMPLE_PLACE_WGSL]),
  ['withPlace'],
  {},
)
const SIDE = 20
/** The first column of what stands to the right. */
const EDGE = 11
const water = (N = [0, 1, 0]) => [...withPlace(N, [0.3, -0.2]), 0]
const SCENE: HeldImage = {
  render: [SIDE, SIDE],
  place: () => water(),
  current: () => [0.4, 0.4, 0.4, 1],
}
/** The columns held on a row past a tile's edge. */
const columns = (image: Partial<HeldImage>) => {
  const { held } = heldTexels({ ...SCENE, ...image })
  return Array.from({ length: SIDE }, (_, x) => x).filter((x) => held([x, 9]))
}
/** What each mode of a layer leaves in the layers' targets where it covers the water. */
const LAYERS: Record<string, { translucency?: number[]; modulation?: number[] }> = {
  'a pane': { translucency: [0.05, 0.05, 0.05, 0.6] },
  'a pane that adds light alone': { translucency: [0.1, 0.1, 0.1, 1] },
  'a pane that adds blue alone': { translucency: [0, 0, 0.1, 1] },
  'a pane that multiplies': { modulation: [0.3, 0.3, 0.3, 0] },
  'a pane that subtracts': { modulation: [0.7, 0.7, 0.7, 0] },
  'a coloured glass': { translucency: [0.02, 0.02, 0.02, 1], modulation: [0.9, 0.4, 0.4, 0] },
}

test('in the open no texel is held; beside a rock, those that touch it', () => {
  assert.deepEqual(columns({}), [])
  const rock = (at: readonly number[]) => (at[0]! >= EDGE ? [0, 0, 0, 0] : water())
  assert.deepEqual(columns({ place: rock }), [EDGE - 1])
})

test('a water that stands upright is water: nothing is held in it', () => {
  assert.deepEqual(columns({ place: () => water([1, 0, 0]) }), [])
  assert.deepEqual(columns({ place: () => water([0, 0, -1]) }), [])
})

for (const [name, layer] of Object.entries(LAYERS)) {
  const over = (covers: (x: number) => boolean) => ({
    translucency: ([x]: number[]) =>
      covers(x!) && layer.translucency ? layer.translucency : [0, 0, 0, 1],
    ...(layer.modulation && {
      modulation: ([x]: number[]) => (covers(x!) ? layer.modulation! : [1, 1, 1, 0]),
    }),
  })
  test(`${name} holds the bed at its edge alone, and none where it covers the whole of it`, () => {
    assert.deepEqual(columns(over((x) => x >= EDGE)), [EDGE - 1, EDGE])
    assert.deepEqual(columns(over(() => true)), [])
  })
  test(`${name} drawn at half the side holds the texels its edge is spread over`, () => {
    const drawn = [SIDE / 2, SIDE / 2] as const
    const held = columns({ ...over((x) => x >= EDGE >> 1), drawn })
    assert.ok(held.includes(EDGE - 1) && held.includes(EDGE), `${held}`)
    assert.ok(held.length <= 4, `${held}`)
    assert.deepEqual(columns({ ...over(() => true), drawn }), [])
  })
}

test('a layer that acts on the display holds the bed at its edge alone, and none where it covers the whole of it', () => {
  const none = { tint: [1, 1, 1, 1], added: [0, 0, 0, 0] }
  for (const [name, value] of [
    ['tint', [0.4, 1, 1, 1]],
    ['added', [0, 0, 0.2, 0]],
  ] as const) {
    const over = (covers: (x: number) => boolean) => ({
      tint: () => none.tint,
      added: () => none.added,
      [name]: ([x]: number[]) => [...(covers(x!) ? value : none[name])],
    })
    assert.deepEqual(columns(over((x) => x >= EDGE)), [EDGE - 1, EDGE], name)
    assert.deepEqual(columns(over(() => true)), [], name)
  }
})

test('a veil that thickens by less than a hundredth a texel holds nothing', () => {
  const veil = ([x]: number[]) => [0.001 * x!, 0.001 * x!, 0.001 * x!, 1 - 0.003 * x!]
  assert.deepEqual(columns({ translucency: veil }), [])
})

test('a glare beside the edge of a glow hides that edge no more than the display’s white does', () => {
  const glow = ([x]: number[]) => (x! >= EDGE ? [0.05, 0.05, 0.05, 1] : [0, 0, 0, 1])
  assert.deepEqual(columns({ translucency: glow, current: () => [90, 90, 90, 1] }), [
    EDGE - 1,
    EDGE,
  ])
})

test('where a layer bends the scene, the bed is held, in a still image too', () => {
  const bends = ([x]: number[]) => (x! >= EDGE ? [0.2, 0, 0, 0] : [0, 0, 0, 0])
  const past = Array.from({ length: SIDE - EDGE + 1 }, (_, i) => EDGE - 1 + i)
  assert.deepEqual(columns({ distortion: bends }), past)
})

test('the bit that holds a texel is one the reprojection leaves', () => {
  for (const bit of Object.values(REPROJECT_BITS)) assert.equal(bit & HELD_BIT, 0)
  assert.ok(HELD_BIT < 256)
})

/** The columns of a row past a tile's edge whose history follows the water's surface, under a pane over the columns `covers` tells. */
const staying = (covers: (x: number) => boolean, image: Partial<HeldImage> = {}) => {
  const pane = ([x]: number[]) => (covers(x!) ? LAYERS['a pane']!.translucency! : [0, 0, 0, 1])
  const { stays } = heldTexels({ ...SCENE, translucency: pane, vector: () => [0, 0], ...image })
  return Array.from({ length: SIDE }, (_, x) => x).filter((x) => stays([x, 9]))
}

test('a texel that takes an older image’s history keeps the vector the rejection wrote it', () => {
  const pane = (x: number) => x >= EDGE
  assert.deepEqual(staying(pane), [EDGE - 1, EDGE])
  assert.deepEqual(staying(pane, { resurrected: ([x]) => x === EDGE }), [EDGE - 1])
})

test('a texel that took the vector of what stands nearer beside it keeps it', () => {
  const pane = (x: number) => x < EDGE - 1
  const place = ([x]: number[]) => (x! >= EDGE ? [0, 0, 0, 0] : water())
  const stands = (z: number) => ({ place, depth: ([x]: number[]) => [x! >= EDGE ? z : 0.5] })
  assert.deepEqual(staying(pane, stands(0.7)), [EDGE - 2], 'a hull before the water')
  assert.deepEqual(staying(pane, stands(0.3)), [EDGE - 2, EDGE - 1], 'a shore behind it')
})

test('a texel in a trough keeps the vector of the nearest of the four beside it, whichever axis it lies along', () => {
  // Nearer texels on every side: a rock to the right, water nearer still below.
  const depths = (rock: number, below: number) => ({
    place: ([x]: number[]) => (x! >= EDGE ? [0, 0, 0, 0] : water()),
    depth: ([x, y]: number[]) => [x! >= EDGE ? rock : y === 9 ? 0.5 : below],
  })
  const pane = (x: number) => x < EDGE - 1
  assert.ok(staying(pane, depths(0.7, 0.8)).includes(EDGE - 1), 'the water’s')
  assert.ok(!staying(pane, depths(0.8, 0.7)).includes(EDGE - 1), 'the rock’s')
  assert.ok(staying(pane, depths(0.7, 0.7)).includes(EDGE - 1), 'alike, the one the analysis takes')
})

test('a history that lay beside a layer a texel wide follows the surface', () => {
  // The bed slid 2.6 texels right: the texel two past the layer reads its history astride it.
  const slid = { vector: () => [(2 * 2.6) / SIDE, 0] }
  assert.ok(staying((x) => x === 10, slid).includes(12))
})

test('a history is asked of its layers wherever it lies, by four means of each target at the most, and where layers are alone', () => {
  const slid = (texels: number) => ({ vector: () => [(2 * texels) / SIDE, 0] })
  const pane = ([x]: number[]) => (x! < 3 ? LAYERS['a pane']!.translucency! : [0, 0, 0, 1])
  const asked = (image: Partial<HeldImage>) => heldTexels({ ...SCENE, ...image }).sampled
  assert.equal(asked(slid(6)), 0, 'no layer is drawn')
  assert.equal(asked({ translucency: pane, ...slid(0) }), 0, 'the bed does not slide')
  assert.ok(asked({ translucency: pane, ...slid(6) }) <= 4 * SIDE * SIDE)
  // Seven texels away, in another tile.
  assert.ok(staying((x) => x === 10, slid(7)).includes(17))
})

test('where the bed’s motion is not drawn, no vector is written again', () => {
  assert.deepEqual(
    staying((x) => x >= EDGE, { vector: undefined }),
    [],
  )
})
