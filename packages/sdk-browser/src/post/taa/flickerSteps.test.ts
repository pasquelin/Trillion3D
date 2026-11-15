// A flicker is a swing back within the flicker period, never a step (#1598). A still texel whose luma
// steps and holds past the period — a shadow leaving a still road, a lamp switched — counts no flicker
// and widens no clamp: its history is rejected at once, as any changed shading's, and where the texel
// counted flickers of its own the step adds none. A texel whose luma swings back within the period —
// every image, or every other image where the period holds two — counts its flickers and widens the
// clamp as the reference does. The reference carries the gradient of a change until it fades, by a
// twentieth an image: a car's shadow leaving the road met the gradient of its arrival, a flicker,
// which the measure's 3×3 maxima spread over the road behind it, the shadow's history kept there in
// specks. The measure runs in JavaScript from the shipped text on a tile whose texels are all alike
// (`onUniformTile`), image after image, each reading the flicker history the last one wrote, as its
// eight bits keep it.
// Mutants, each red here: the gradient carried over every image without a swing (`carries` always,
// the reference's: the step counts against its arrival, and adds its whole contrast to a counting
// texel's swings); never (`carries` the swing alone: the swing every other image counts none); the
// carried mark left unwritten or unread (`carriedOver` false, `stored.y` none: carried on and on, the
// step counts at 60 images a second); the period holding two images at any rate (`periodHoldsTwo`
// true: at 30 images a second a step held one image counts) or at none (the swing every other image
// counts none); the carried gradient read unshifted (its swing the half range's, not the
// reference's); the rate of two images at a period of two (an image a little longer than 60 hertz's
// holds one).
import test from 'node:test'
import assert from 'node:assert/strict'
import { LANE_ROWS_GUARANTEED } from './rejectionNetworkWgsl.ts'
import { onUniformTile } from './rejectionNetwork.fixture.ts'
import { measureProgramOf } from './rejectionField.fixture.ts'
import { FLICKER_TWO_IMAGES_RATE, flickerCountRate } from './flickerRates.ts'

const ROWS = LANE_ROWS_GUARANTEED

/** The road lit and in a car's shadow: flicker lumas, in the gamma space. */
const LIT = 0.6,
  SHADED = 0.2
/** The flicker count's fade-in rates at 30 and 60 images a second: periods of one image and two. */
const AT_30 = flickerCountRate(1000 / 30),
  AT_60 = flickerCountRate(1000 / 60)

/** What an image gives the tile's texels: the rejection's blend, the plain one (no flicker error),
 *  the flicker error, and the flicker history written, as its eight bits keep it. */
type Image = { blend: number; plain: number; error: number; words: number[] }
type Measures = {
  flickerHeldMeasured: (...args: unknown[]) => { blend: number[]; error: number[] }
  heldMeasured: (...args: unknown[]) => { blend: number[] }
}
type Luma = (i: number) => number

const rows = <T>(make: () => T) => Array.from({ length: ROWS }, make)
const grey = (v: number) => [v, v, v]
/** A word as an eight-bit channel keeps it. */
const eightBits = (v: number) => Math.round(Math.min(Math.max(v, 0), 1) * 255) / 255

/**
 * The `count` images `program` gives a still tile whose flicker luma is `lumaAt(i)` at image `i`, at
 * the count's rate `rate`: the flicker history settled on the first image's luma — its total and
 * count `held`, none by default —, the colour history the last image's input (one the rejection
 * replaced whole), the scene colour the luma's.
 */
function imagesOf(program: string, lumaAt: Luma, count: number, rate: number, held = [0, 0]) {
  let words = [lumaAt(0), 127 / 255, ...held].map(eightBits)
  let before = lumaAt(0)
  const found: Image[] = []
  for (let i = 0; i < count; i++) {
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
const swingingEvery = (n: number): Luma => (i) => (Math.floor(i / n) % 2 ? SHADED : LIT)
/** The images at which the luma changed. */
const swingsOf = (lumaAt: Luma, count: number) =>
  Array.from({ length: count }, (_, i) => i).filter((i) => i > 0 && lumaAt(i) !== lumaAt(i - 1))

const PROGRAM = measureProgramOf('rgba8unorm')

/** `program` carrying its gradient as the reference does: over every image without a swing, never
 *  marked. */
function carriedOn(program: string) {
  const carries = /let carries=[^;]*;/
  const mark = /carriedOver\[r\]=[^;]*;/
  assert.match(program, carries)
  assert.match(program, mark)
  return program.replace(carries, 'let carries=true;').replace(mark, 'carriedOver[r]=false;')
}
const REFERENCE = carriedOn(PROGRAM)

test('the period holds two images from one and a half: at 30 images a second one, about 60 two', () => {
  assert.ok(flickerCountRate(1000 / 30) < FLICKER_TWO_IMAGES_RATE)
  for (const interval of [1000 / 50, 1000 / 58, 1000 / 60, null])
    assert.ok(flickerCountRate(interval) >= FLICKER_TWO_IMAGES_RATE, `${interval} ms`)
})

const STEPS: [string, number, Luma][] = [
  ['at 30 images a second, a shadow one image past its arrival', AT_30, shadowOver(3, 2)],
  ['at 60 images a second, a shadow two images past its arrival', AT_60, shadowOver(3, 3)],
  ['at 60 images a second, a car’s whole shadow', AT_60, shadowOver(3, 12)],
  ['at 30 images a second, a lamp switched every other image', AT_30, swingingEvery(2)],
]
const STEP_IMAGES = 24

test('a still texel whose luma steps and holds past the period counts no flicker, widens no clamp, and its history is rejected at once', () => {
  for (const [name, rate, luma] of STEPS) {
    const images = imagesOf(PROGRAM, luma, STEP_IMAGES, rate)
    images.forEach(({ blend, plain, error, words }, i) => {
      assert.equal(words[3], 0, `${name}, image ${i}: no flicker counted`)
      assert.equal(error, 0, `${name}, image ${i}: no flicker error`)
      assert.equal(blend, plain, `${name}, image ${i}: the clamp is the plain one`)
    })
    // Where the light came back, the shadow's history is rejected whole.
    const back = swingsOf(luma, STEP_IMAGES).find((i) => luma(i) === LIT)!
    assert.ok(
      images[back].plain < 0.1,
      `${name}: the shadow's history rejected (${images[back].plain})`,
    )
    // The reference counted the light coming back against the shadow's arrival.
    assert.ok(
      imagesOf(REFERENCE, luma, STEP_IMAGES, rate).some(({ words }) => words[3] > 0),
      `${name}: the reference counts a flicker`,
    )
  }
})

test('where a still texel counted flickers of its own, a step held past the period adds none to them', () => {
  // A kerb's edge, whose flickers under the jitter its history counted: nine of them, swings of a
  // twentieth. At 60 images a second the shadow arrives at image 1 and leaves at image 4; against
  // it, the same texel left in the shadow.
  const held = [0.45, 9 / 20]
  const count = 12
  const run = (program: string, shaded: number) =>
    imagesOf(program, shadowOver(1, shaded), count, AT_60, held)
  const step = run(PROGRAM, 3),
    dark = run(PROGRAM, count)
  step.forEach((image, i) => {
    assert.equal(image.error, dark[i].error, `image ${i}: the error its own flickers give`)
    assert.deepEqual(
      image.words.slice(2),
      dark[i].words.slice(2),
      `image ${i}: their total and count`,
    )
  })
  assert.ok(step[4].error > 0, 'its own flickers widen the clamp')
  // The reference adds the step to them: a flicker more, the shadow's whole contrast its swing.
  const [stepped, left] = [run(REFERENCE, 3), run(REFERENCE, count)]
  assert.ok(stepped[4].error > left[4].error, 'the reference widens the clamp further')
})

const SWINGS: [string, number, Luma][] = [
  ['every image at 30 images a second', AT_30, swingingEvery(1)],
  ['every image at 60 images a second', AT_60, swingingEvery(1)],
  ['every other image at 60 images a second', AT_60, swingingEvery(2)],
]
const SWING_IMAGES = 40

test('a still texel whose luma swings back within the period counts its flickers and widens the clamp as the reference does', () => {
  for (const [name, rate, luma] of SWINGS) {
    const images = imagesOf(PROGRAM, luma, SWING_IMAGES, rate),
      was = imagesOf(REFERENCE, luma, SWING_IMAGES, rate)
    images.forEach((image, i) => {
      const near = (a: number, b: number, what: string) =>
        assert.ok(
          Math.abs(a - b) < 1e-6,
          `${name}, image ${i}: ${what} ${a}, the reference's ${b}`,
        )
      near(image.error, was[i].error, 'error')
      near(image.blend, was[i].blend, 'blend')
      // The history, the total and the count; the gradient's word marks what it carries.
      for (const k of [0, 2, 3]) near(image.words[k], was[i].words[k], `word ${k}`)
    })
    assert.ok(images.some(({ words }) => words[3] > 0), `${name}: the flicker counted`)
    const last = images[swingsOf(luma, SWING_IMAGES).at(-1)!]
    assert.ok(last.error > 0, `${name}: the flicker error (${last.error})`)
    assert.ok(
      last.blend > last.plain + 0.1,
      `${name}: the clamp widened (${last.blend}, plain ${last.plain})`,
    )
  }
})
