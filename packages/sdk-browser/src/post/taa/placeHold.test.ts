// The pass that says which texels of a water's bed stay at their centre (`placeHoldWgsl.ts`, #1774): beside what is no water, and wherever a
// layer over the water begins, whatever it does to the scene. Under a layer all alike the bed moves as in the open, and a water that stands
// upright is water. Mutants, each red here: the layers known by their transmittance alone, the water by the height of its normal.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { REPROJECT_BITS } from './reprojectWgsl.ts'
import { SAMPLE_PLACE_WGSL, TOLD_MASK, TOLD_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { type HeldImage, heldTexels } from './placeHold.fixture.ts'

const { withPlace } = shaderRun<{ withPlace: (N: number[], place: number[]) => number[] }>(
  wgslProgram('', [SAMPLE_PLACE_WGSL]),
  ['withPlace'],
  {},
)
const SIDE = 20
/** The first column of what stands to the right. */
const EDGE = 11
/** Where the water read its bed, off a texel's centre. */
const PLACE = [0.3, -0.2]
const water = (N = [0, 1, 0]) => [...withPlace(N, PLACE), 0]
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

test('where the image draws no layer, its own program holds the same texels and lays the same words', () => {
  const rock = ([x, y]: readonly number[]) => (x! >= EDGE && y! > 5 ? [0, 0, 0, 0] : water())
  const glass = ([x]: readonly number[]) => (x! < 4 ? [0.01, 0, 0, 0] : [0, 0, 0, 0])
  const [one, other] = [true, false].map((open) =>
    heldTexels({ ...SCENE, place: rock, distortion: glass, open }),
  ) as [ReturnType<typeof heldTexels>, ReturnType<typeof heldTexels>]
  let held = 0
  for (let i = 0; i < SIDE * SIDE; i++) {
    const at = [i % SIDE, Math.floor(i / SIDE)]
    assert.deepEqual([one.held(at), one.word(at)], [other.held(at), other.word(at)], `${at}`)
    if (one.held(at)) held++
  }
  assert.ok(held > SIDE && held < (SIDE * SIDE) / 2, `${held}`)
})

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

test("a texel's word tells its place, its centre where it is held, and keeps what the update reads of it", () => {
  for (const bit of Object.values(REPROJECT_BITS)) assert.equal(bit & TOLD_MASK, 0)
  const { toldPlace } = shaderRun<{ toldPlace: (word: number) => number[] }>(
    wgslProgram('', [TOLD_PLACE_WGSL]),
    ['toldPlace'],
    {},
  )
  const { word, held } = heldTexels({
    ...SCENE,
    place: ([x]: number[]) => (x! < EDGE ? water() : [0, 0, 0, 0]),
  })
  assert.ok(held([EDGE - 1, 4]) && !held([EDGE - 3, 4]))
  // The bits under the place's, the reprojection's and its edge's, as they were.
  for (const x of [EDGE - 3, EDGE - 1]) assert.equal(word([x, 4]) & 0xffff, 0xffff)
  assert.equal(word([EDGE - 1, 4]) >>> 16, 0)
  assert.deepEqual(toldPlace(word([EDGE - 1, 4])), [0, 0, 1])
  const told = toldPlace(word([EDGE - 3, 4]))
  assert.equal(told[2], 1)
  for (const axis of [0, 1]) assert.ok(Math.abs(told[axis]! - PLACE[axis]!) <= 1 / 32)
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

const slid = (texels: number, side = SIDE) => ({ vector: () => [(2 * texels) / side, 0] })

test('a history is asked of its layers wherever it lies, in the targets past the tile alone', () => {
  const none = heldTexels({ ...SCENE, ...slid(6) })
  assert.deepEqual([none.sampled, none.depths, none.vectors], [0, 0, 0], 'no layer is drawn')
  // A coloured glass over the whole of four tiles: two targets.
  const render = [16, 16] as const
  const glass = { translucency: () => [0.02, 0.02, 0.02, 1], modulation: () => [0.9, 0.4, 0.4, 0] }
  const asked = (texels: number) =>
    heldTexels({ ...SCENE, ...glass, render, ...slid(texels, 16) }).sampled / (4 * 2 * 4)
  assert.equal(asked(0), 0, 'the bed does not slide')
  // The four by four about the history leave the ten by ten read at the tile's first column and last row; slid far, but in one column.
  assert.equal(asked(0.5), 64 - 7 * 7)
  assert.equal(asked(6), 64 - 7)
  // Seven texels away, in another tile.
  assert.ok(staying((x) => x === 10, slid(7)).includes(17))
})

test('the texels of the tile and those of the targets answer alike, wherever the edge stands in the tile', () => {
  const side = 48
  for (const [name, layer] of Object.entries(LAYERS))
    for (const texels of [-4.3, -1.2, 0.4, 1.2, 2.6]) {
      const about = (edge: number) => {
        const over = (value: number[] | undefined, none: number[]) =>
          value && (([x]: number[]) => (x! >= edge ? value : none))
        const { stays } = heldTexels({
          ...{ render: [side, 16], place: SCENE.place, current: SCENE.current },
          translucency: over(layer.translucency ?? [0, 0, 0, 1], [0, 0, 0, 1]),
          modulation: over(layer.modulation, [1, 1, 1, 0]),
          vector: () => [(2 * texels) / side, 0],
        })
        return Array.from({ length: 17 }, (_, i) => i - 8).filter((x) => stays([edge + x, 4]))
      }
      const first = about(16)
      assert.ok(first.length, `${name}, slid ${texels}`)
      for (let edge = 17; edge < 24; edge++)
        assert.deepEqual(about(edge), first, `${name}, slid ${texels}, ${edge}`)
    }
})

test('under a veil that thickens evenly the bed keeps its motion till the veil has changed by three hundredths; past a faint edge it does not', () => {
  const veil = ([x]: number[]) => [0, 0, 0, 0.9 - 0.004 * x!]
  const step = ([x]: number[]) => [0, 0, 0, x! >= 4 ? 0.9 : 0.88]
  for (const texels of [0.5, 1.5, 3, 5]) {
    const { stays } = heldTexels({ ...SCENE, translucency: veil, ...slid(texels) })
    // Off the image's border, past which a history repeats its last texel.
    for (let x = 9; x < SIDE - 2; x++) assert.ok(!stays([x, 9]), `slid ${texels}, ${x}`)
  }
  assert.ok(heldTexels({ ...SCENE, translucency: veil, ...slid(9) }).stays([14, 9]), 'slid 9')
  // The four by four about the history lie whole on the other side of the edge.
  assert.ok(heldTexels({ ...SCENE, translucency: step, ...slid(6) }).stays([7, 9]))
})

test('a tint and an added light that change evenly hold the same three hundredths, along either axis', () => {
  // The light is weighed against the image's, 0.4.
  const ramps: Record<string, (at: number) => Partial<HeldImage>> = {
    'a tint': (k) => ({ tint: (p) => Array(4).fill(0.9 - 0.004 * p[k]!) }),
    'an added light': (k) => ({
      translucency: (p) => [...Array(3).fill(0.2 + 0.4 * 0.004 * p[k]!), 1],
    }),
  }
  for (const [name, ramp] of Object.entries(ramps))
    for (const axis of [0, 1]) {
      const stays = (texels: number) => {
        const slide = (2 * texels) / SIDE
        const vector = () => (axis ? [0, -slide] : [slide, 0])
        return heldTexels({ ...SCENE, ...ramp(axis), vector }).stays(axis ? [9, 14] : [14, 9])
      }
      assert.deepEqual([stays(3), stays(9)], [false, true], `${name}, axis ${axis}`)
    }
})

test('one step of eight bits in a display layer is no edge, however far the bed slides', () => {
  const tint = ([x]: number[]) => [(x! < 8 ? 200 : 201) / 255, 1, 1, 1]
  for (const texels of [3, 6, 9]) {
    const { stays } = heldTexels({ ...SCENE, tint, ...slid(texels) })
    for (let x = 0; x < SIDE; x++) assert.ok(!stays([x, 9]), `slid ${texels}, ${x}`)
  }
})

test('the depth is read where the bed moves alone, under a camera that moves', () => {
  const pane = () => LAYERS['a pane']!.translucency!
  const depths = (image: Partial<HeldImage>) =>
    heldTexels({ ...SCENE, translucency: pane, ...slid(0), ...image }).depths
  assert.equal(depths({ moved: true, moves: () => false }), 0)
  assert.equal(depths({ moved: true }), SIDE * SIDE)
  assert.equal(depths({}), 0, 'a camera that stands')
})

test('where the bed’s motion is not drawn, no vector is written again', () => {
  assert.deepEqual(
    staying((x) => x >= EDGE, { vector: undefined }),
    [],
  )
})
