// A bed seen through water that stands, a display twice the image's side, the view still (#1774). The bent ray ends between two texels of
// the scene's copy. Read between them, an edge shows twice, a render pixel apart, at the same two places image after image: the copy's
// texels and the water's pixel share the jitter. The display shows it in stairs. Read at the nearest texel and taken by the update where it
// was read (`samplePlaceWgsl.ts`), it is as sharp as read at the very place. The pass's texts are run as shipped (`slidingBed.fixture.ts`).
// Mutants, each red here: the place left out of the update, or taken the other way.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { SAMPLE_PLACE_WGSL, TOLD_MASK, TOLD_PLACE_WGSL } from './samplePlaceWgsl.ts'
import { type BedRead, dotsOf, slidingBed, strayOf } from './slidingBed.fixture.ts'

const [IMAGES, SETTLED] = [44, 36]
/** How far past a texel's centre the bent ray ends, texels. */
const PAST = [0.2, 0.5]

const stood = (read?: BedRead) =>
  slidingBed(
    Array.from({ length: IMAGES }, () => ({ slid: 0, vector: 0 })),
    read,
  ).slice(SETTLED)
const between = (past: number): BedRead => ({
  seen: (bed, x) => (1 - past) * bed(x - past) + past * bed(x + 1 - past),
})
const nearest = (past: number): BedRead => {
  const place = Math.round(past) - past
  return { seen: (bed, x) => bed(x + place), place }
}

test('a bed read at the nearest texel and taken where it was read shows no stairs, and is as sharp as the bed itself', () => {
  const exact = strayOf(stood())
  const twice = PAST.map((past) => stood(between(past)))
  assert.ok(
    twice.some((images) => dotsOf(images) > 30),
    `stairs between two texels: ${twice.map(dotsOf)}`,
  )
  PAST.forEach((past, i) => {
    const images = stood(nearest(past))
    assert.equal(dotsOf(images), 0, `${past} past the centre`)
    const stray = strayOf(images)
    assert.ok(stray < 1.15 * exact, `${past}: ${stray} levels from the bed, ${exact} at the best`)
    assert.ok(stray < strayOf(twice[i]!) / 1.5, `${past}: sharper than between two texels`)
  })
})

/** The nearest half float, as the water's normals keep it, of a number from 2^-14 up. */
const half = (v: number) => {
  if (!v) return v
  const step = 2 ** (Math.floor(Math.log2(Math.abs(v))) - 10)
  return Math.round(v / step) * step
}

test("a normal's length tells the place as half floats keep it, and a unit normal tells none", () => {
  const { withPlace, toldBits, toldPlace } = shaderRun<{
    withPlace: (N: number[], place: number[]) => number[]
    toldBits: (carried: number[]) => number
    toldPlace: (word: number) => number[]
  }>(
    wgslProgram('', [SAMPLE_PLACE_WGSL, TOLD_PLACE_WGSL]),
    ['withPlace', 'toldBits', 'toldPlace'],
    {},
  )
  // Laid on a word whose other bits are all set.
  const placeOf = (carried: number[]) => {
    const told = toldBits(carried)
    assert.equal(told & ~TOLD_MASK, 0)
    return toldPlace((~TOLD_MASK | told) >>> 0)
  }
  for (let n = 0; n < 400; n++) {
    const [up, turn] = [0.02 + 0.98 * ((n * 0.618) % 1), n * 2.4]
    const flat = Math.sqrt(1 - up * up)
    const N = [flat * Math.cos(turn), up, flat * Math.sin(turn)]
    const place = [((n * 0.31) % 1) - 0.5, ((n * 0.77) % 1) - 0.5]
    const read = placeOf(withPlace(N, place).map(half))
    place.forEach((v, axis) => assert.ok(Math.abs(read[axis]! - v) <= 1 / 32 + 1e-9, `${n}`))
    assert.equal(read[2], 1)
    assert.deepEqual(placeOf(N.map(half)), [0, 0, 0])
    assert.deepEqual(placeOf(withPlace(N, [0, 0]).map(half)), [0, 0, 1], 'read at its own place')
  }
  assert.deepEqual(placeOf([0, 0, 0]), [0, 0, 0])
})
