// The flicker measure keeps the gradient as the reference keeps it: faded by a twentieth over
// every image without a flicker, dropped at one. A swing back meets the last swing however many
// images lie between, at any frame rate, and counts. A lone step held past the period — a shadow
// crossing a still road — counts one flicker, which the count's fade-in over the period leaves
// without error: the clamp is the plain one and the shadow's history is rejected as any changed
// shading's. Where the texel counted flickers of its own, the step's return adds its swing to
// them. The measure runs in JavaScript from the shipped text on a tile whose texels are all alike
// (`onUniformTile`), image after image, each reading the flicker history the last one wrote, as
// its eight bits keep it.
// Mutants, each red here: the gradient kept dropped over an image without a swing (it fades to
// none at once, and no swing past such an image counts); kept unfaded (its ratio one, not 0.95);
// the count's fade-in taken out (a lone step widens the clamp).
import test from 'node:test'
import assert from 'node:assert/strict'
import { LANE_ROWS_GUARANTEED } from './rejectionNetworkWgsl.ts'
import { onUniformTile } from './rejectionNetwork.fixture.ts'
import { measureProgramOf } from './rejectionField.fixture.ts'
import { flickerCountRate } from './flickerRates.ts'

const ROWS = LANE_ROWS_GUARANTEED

/** The road lit and in a car's shadow: flicker lumas, in the gamma space. */
const LIT = 0.6,
  SHADED = 0.2
/** The flicker count's fade-in rates at 15, 30 and 60 images a second: periods of half an image,
 *  one and two. */
const AT_15 = flickerCountRate(1000 / 15),
  AT_30 = flickerCountRate(1000 / 30),
  AT_60 = flickerCountRate(1000 / 60)
/** The flickers the count's word holds over its whole range. */
const COUNT_RANGE = 20
/** One flicker as the count's eight bits keep it: steps of `COUNT_RANGE`/255, floored. */
const ONE_FLICKER = Math.floor(255 / COUNT_RANGE) / 255

/** What an image gives the tile's texels: the rejection's blend, the plain one (no flicker error),
 *  the flicker error, and the flicker history written, as its eight bits keep it. */
type Image = { blend: number; plain: number; error: number; words: number[] }
type Measures = {
  flickerHeldMeasured: (...args: unknown[]) => { blend: number[]; error: number[] }
  heldMeasured: (...args: unknown[]) => { blend: number[] }
}
type Luma = (i: number) => number
/** The flicker history a texel held before the first image: the gradient it kept, its total, and
 *  its count of flickers. */
type Held = { gradient?: number; total?: number; count?: number }

const rows = <T>(make: () => T) => Array.from({ length: ROWS }, make)
const grey = (v: number) => [v, v, v]
/** A word as an eight-bit channel keeps it. */
const eightBits = (v: number) => Math.round(Math.min(Math.max(v, 0), 1) * 255) / 255
/** The gradient a word keeps, in steps of its rounding (`127 + 127·g` in 255ths). */
const keptSteps = (word: number) => Math.round(word * 255) - 127

/**
 * The `images` images `program` gives a still tile whose flicker luma is `lumaAt(i)` at image `i`,
 * at the count's rate `rate`: the flicker history settled on the first image's luma — its gradient,
 * total and count `held`, none by default —, the colour history the last image's input (one the
 * rejection replaced whole), the scene colour the luma's.
 */
function imagesOf(program: string, lumaAt: Luma, images: number, rate: number, held: Held = {}) {
  let words = [
    lumaAt(0),
    ((1 + (held.gradient ?? 0)) * 127) / 255,
    held.total ?? 0,
    (held.count ?? 0) / COUNT_RANGE,
  ].map(eightBits)
  let before = lumaAt(0)
  const found: Image[] = []
  for (let i = 0; i < images; i++) {
    const luma = lumaAt(i)
    let stored: number[] = []
    const run = onUniformTile<Measures>(program, ['flickerHeldMeasured', 'heldMeasured'], {
      view: {
        params: [0, 0, 0, 0],
        quality: [1, 0, 0, 0],
        preExposure: [1, 1, rate, rate],
        rates: [0, 1 / 65, 0, 0],
      },
      quadMeasuredLuma: () => luma,
      quadMoving: () => 0,
      flickerAt: () => [...words],
      flickerOut: {},
      textureStore: (_t: unknown, _p: unknown, value: number[]) => {
        stored = value.map(eightBits)
      },
    })
    const pixel = Array.from({ length: ROWS }, (_, r) => [0, r])
    const input = rows(() => grey(luma * luma)),
      history = rows(() => grey(before * before)),
      none = rows(() => 0)
    const measured = run.flickerHeldMeasured(
      pixel,
      none,
      rows(() => grey((0.17 * luma) / (1 - luma))),
      rows(() => [0, 0, 0, 1]),
      pixel,
      rows(() => true),
      none,
      input,
      history,
    )
    const plain = run.heldMeasured(input, history, none, none, false).blend[0]
    found.push({ blend: measured.blend[0], plain, error: measured.error[0], words: stored })
    words = stored
    before = luma
  }
  return found
}

/** A still texel lit, in shadow from image `from` for `shaded` images, lit again after. */
function shadowOver(from: number, shaded: number): Luma {
  return (i) => (i >= from && i < from + shaded ? SHADED : LIT)
}
/** A still texel's luma swinging between the two every `n` images. */
const swingingEvery =
  (n: number): Luma =>
  (i) =>
    Math.floor(i / n) % 2 ? SHADED : LIT
/** The images at which the luma changed. */
const swingsOf = (lumaAt: Luma, count: number) =>
  Array.from({ length: count }, (_, i) => i).filter((i) => i > 0 && lumaAt(i) !== lumaAt(i - 1))

const PROGRAM = measureProgramOf('rgba8unorm')

const RATES: [string, number][] = [
  ['at 15 images a second', AT_15],
  ['at 30 images a second', AT_30],
  ['at 60 images a second', AT_60],
]

test('the gradient a still texel kept fades by a twentieth over each image without a swing, at any frame rate', () => {
  const kept = 40
  for (const [name, rate] of RATES) {
    const images = imagesOf(PROGRAM, () => LIT, 12, rate, { gradient: kept / 127 })
    let before = kept
    images.forEach(({ error, words }, i) => {
      // The word's rounding is half a step either way.
      const now = keptSteps(words[1])
      assert.ok(
        Math.abs(now - 0.95 * before) <= 0.5 + 1e-3,
        `${name}, image ${i}: ${now} steps kept of ${before}`,
      )
      assert.equal(words[3], 0, `${name}, image ${i}: no flicker counted`)
      assert.equal(error, 0, `${name}, image ${i}: no flicker error`)
      before = now
    })
    assert.ok(before > 0, `${name}: the gradient still kept after twelve images (${before})`)
  }
})

const SWINGS_APART: [string, number, Luma][] = [
  ['every image at 30 images a second', AT_30, swingingEvery(1)],
  ['every other image at 15 images a second', AT_15, swingingEvery(2)],
  ['every third image at 30 images a second', AT_30, swingingEvery(3)],
  ['every fifth image at 60 images a second', AT_60, swingingEvery(5)],
]
const APART_IMAGES = 24

test('a still texel whose luma swings back counts each swing, however many images without one lie between', () => {
  for (const [name, rate, luma] of SWINGS_APART) {
    const images = imagesOf(PROGRAM, luma, APART_IMAGES, rate)
    const [first, ...after] = swingsOf(luma, APART_IMAGES)
    // The first change meets no gradient kept: no flicker.
    for (let i = 0; i <= first; i++)
      assert.equal(images[i].words[3], 0, `${name}, image ${i}: no flicker yet`)
    for (const i of after)
      assert.ok(
        images[i].words[3] > images[i - 1].words[3],
        `${name}, image ${i}: the swing counted (${images[i].words[3]})`,
      )
  }
})

const STEPS: [string, number, Luma][] = [
  ['at 15 images a second, a shadow held three images', AT_15, shadowOver(3, 3)],
  ['at 30 images a second, a shadow one image past its arrival', AT_30, shadowOver(3, 2)],
  ['at 60 images a second, a shadow two images past its arrival', AT_60, shadowOver(3, 3)],
  ['at 60 images a second, a car’s whole shadow', AT_60, shadowOver(3, 12)],
]
const STEP_IMAGES = 24

test('a still texel whose luma steps and comes back counts one flicker, which the fade-in leaves without error: the clamp the plain one, the history rejected', () => {
  for (const [name, rate, luma] of STEPS) {
    const images = imagesOf(PROGRAM, luma, STEP_IMAGES, rate)
    const back = swingsOf(luma, STEP_IMAGES).find((i) => luma(i) === LIT)!
    images.forEach(({ blend, plain, error, words }, i) => {
      if (i < back) assert.equal(words[3], 0, `${name}, image ${i}: no flicker before the return`)
      assert.equal(error, 0, `${name}, image ${i}: no flicker error`)
      assert.equal(blend, plain, `${name}, image ${i}: the clamp is the plain one`)
    })
    // The light coming back met the shadow's arrival, faded: one flicker.
    assert.equal(images[back].words[3], ONE_FLICKER, `${name}: the return is one flicker`)
    // Where the light came back, the shadow's history is rejected whole.
    assert.ok(
      images[back].plain < 0.1,
      `${name}: the shadow's history rejected (${images[back].plain})`,
    )
  }
})

test('where a still texel counted flickers of its own, a step coming back adds its swing to them and widens the clamp further', () => {
  // A kerb's edge, whose flickers under the jitter its history counted: nine of them, swings of a
  // twentieth. At 60 images a second the shadow arrives at image 1 and leaves at image 4; against
  // it, the same texel left in the shadow.
  const held = { total: 0.45, count: 9 }
  const images = 12
  const run = (shaded: number) => imagesOf(PROGRAM, shadowOver(1, shaded), images, AT_60, held)
  const step = run(3),
    dark = run(images)
  for (let i = 0; i < 4; i++) {
    assert.equal(step[i].error, dark[i].error, `image ${i}: the error its own flickers give`)
    assert.deepEqual(step[i].words, dark[i].words, `image ${i}: its flicker history`)
  }
  assert.ok(dark[4].error > 0, 'its own flickers widen the clamp')
  assert.ok(step[4].words[3] > dark[4].words[3], 'the return is a flicker more')
  assert.ok(step[4].words[2] > dark[4].words[2], 'its swing added to the total')
  assert.ok(step[4].error > dark[4].error, 'the clamp widened further')
})

const SWINGS: [string, number, Luma][] = [
  ['every image at 30 images a second', AT_30, swingingEvery(1)],
  ['every image at 60 images a second', AT_60, swingingEvery(1)],
  ['every other image at 60 images a second', AT_60, swingingEvery(2)],
]
const SWING_IMAGES = 40

test('a still texel whose luma swings back often enough counts its flickers and widens the clamp', () => {
  for (const [name, rate, luma] of SWINGS) {
    const images = imagesOf(PROGRAM, luma, SWING_IMAGES, rate)
    assert.ok(
      images.some(({ words }) => words[3] > 0),
      `${name}: the flicker counted`,
    )
    const last = images[swingsOf(luma, SWING_IMAGES).at(-1)!]
    assert.ok(last.error > 0, `${name}: the flicker error (${last.error})`)
    assert.ok(
      last.blend > last.plain + 0.1,
      `${name}: the clamp widened (${last.blend}, plain ${last.plain})`,
    )
  }
})
