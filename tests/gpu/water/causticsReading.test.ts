// What the caustics' proof reads of its images (`causticsReading.ts`): a floor without the sun's shadow is said as that,
// whatever else is black in the image, and a pattern laid under a shadow passes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { failuresOf, readInstants, type Shot } from './causticsReading.ts'

const W = 200,
  H = 80

/** An image of a grey floor behind a black beam, in its shadow or not, `pattern` the light of each column. */
function shot(
  shadowed: boolean,
  pattern: (x: number) => number,
  counts = { projected: 9, laid: 9 },
) {
  const body = Buffer.alloc(W * H * 4, 255)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const beam = x >= 0.7 * W && x < 0.86 * W,
        dark = beam || (shadowed && x >= 0.62 * W && x < 0.7 * W)
      body.fill(dark ? 0 : Math.round(66 * pattern(x)), (y * W + x) * 4, (y * W + x) * 4 + 3)
    }
  return { image: { body, w: W, h: H }, shadows: 'max', ...counts } as Shot
}
const even = () => 1
/** Light and dark columns, the bright ones on `phase`. */
const lines = (phase: number) => (x: number) => (x % 2 === phase ? 1.2 : 0.74)
const NONE = { projected: 9, laid: 0 }

test('a floor without the sun’s shadow fails as that, though the beam itself is black', () => {
  const unlit = { projected: 0, laid: 0 }
  const failures = failuresOf(
    readInstants([{ without: shot(false, even, unlit), laid: shot(false, even, unlit) }]),
  )
  assert.equal(failures.length, 1)
  assert.match(failures[0]!, /no sun shadow .*0 projections/)
})

test('a pattern no image laid fails as that', () => {
  const [failure] = failuresOf(
    readInstants([{ without: shot(true, even, NONE), laid: shot(true, even, NONE) }]),
  )
  assert.match(failure!, /no image laid the pattern, of 9 projections/)
})

test('a pattern that moves, keeps the light and leaves the shadow dark holds; one that stands still does not', () => {
  const instant = (phase: number) => ({
    without: shot(true, even, NONE),
    laid: shot(true, lines(phase)),
  })
  assert.deepEqual(failuresOf(readInstants([instant(0), instant(1)])), [])
  assert.match(failuresOf(readInstants([instant(0), instant(0)])).join(), /stood still/)
})

test('a pattern half as strong as the waves’ own light fails', () => {
  const weak = (x: number) => (x % 2 ? 1.06 : 0.92)
  const [failure] = failuresOf(
    readInstants([{ without: shot(true, even, NONE), laid: shot(true, weak) }]),
  )
  assert.match(failure!, /no pattern on the floor \(0\.1/)
})
