// The ghost judge on pictures whose answer is known by construction: a picture against itself has
// no error; a trail of known size reads, inside its mask, the error of its two colours alone; a
// shot's numbers are its map's; a path's spreads and ranking come from its frames' numbers.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { flipMap, flipMean, mapQuantile, mapWorst } from '../../runner/references/flip.ts'
import { judgePath, judgeShot, type JudgedFrame } from './judge.ts'

/** A `side × side` picture whose pixel `(x, y)` is the grey `level(x, y)`. */
function picture(side: number, level: (x: number, y: number) => number) {
  const rgba = new Uint8Array(side * side * 4)
  for (let i = 0; i < side * side; i++) {
    const grey = level(i % side, Math.floor(i / side))
    rgba.set([grey, grey, grey, 255], i * 4)
  }
  return { width: side, height: side, rgba }
}
/** The pixels of a `side × side` square with corners `from` and `to` (excluded), as a mask. */
const square = (side: number, from: number, to: number) =>
  Uint8Array.from({ length: side * side }, (_, i) => {
    const [x, y] = [i % side, Math.floor(i / side)]
    return +(x >= from && x < to && y >= from && y < to)
  })

test('a picture against itself has no error, settled and inside a mask included', () => {
  const ramp = picture(32, (x, y) => (x * 9 + y * 5) % 256)
  const { map, ...numbers } = judgeShot(ramp, ramp, { settled: ramp, mask: square(32, 4, 12) })
  assert.deepEqual(numbers, { mean: 0, p95: 0, worst: 0, inMask: 0, settledMean: 0 })
  assert.ok(map.every((e) => e === 0))
})

// The filters reach 10 pixels: inside a 40-pixel trail, 10 pixels from its edges, every pixel
// sees only the trail's grey against the reference's, the error of two flat pictures of those
// greys; 21 pixels away from it, none.
test('a trail of known size reads, inside its mask, the error of its two colours alone', () => {
  const reference = picture(96, () => 128),
    trail = picture(96, (x, y) => (x >= 24 && x < 64 && y >= 24 && y < 64 ? 200 : 128))
  const flat = flipMap(reference.rgba, picture(96, () => 200).rgba, 96, 96)[0]
  const inside = judgeShot(trail, reference, { mask: square(96, 34, 54) })
  assert.equal(inside.inMask, flat)
  assert.ok(flat > 0.3, `two greys 72 levels apart are seen, ${flat}`)
  assert.equal(judgeShot(trail, reference, { mask: square(96, 0, 3) }).inMask, 0)
  assert.equal(judgeShot(trail, reference, { mask: new Uint8Array(96 * 96) }).inMask, null)
  assert.equal(judgeShot(trail, reference).inMask, null, 'no mask, no number')
})

test('a shot’s numbers are its map’s mean, 95th percentile and worst; settled is held to the reference', () => {
  const reference = picture(40, (x, y) => (x * 6 + y * 3) % 256),
    live = picture(40, (x, y) => (x < 20 ? (x * 6 + y * 3) % 256 : (x * 3 + y * 7) % 256))
  const shot = judgeShot(live, reference, { settled: live })
  assert.deepEqual(shot.map, flipMap(reference.rgba, live.rgba, 40, 40))
  assert.equal(shot.mean, mean(shot.map))
  assert.equal(shot.mean, flipMean(reference.rgba, live.rgba, 40, 40))
  assert.equal(shot.p95, mapQuantile(shot.map, 0.95))
  assert.equal(shot.worst, mapWorst(shot.map))
  assert.ok(shot.mean > 0 && shot.mean < shot.p95 && shot.p95 <= shot.worst)
  assert.equal(shot.settledMean, shot.mean, 'the settled picture is the live one')
  assert.equal(judgeShot(live, reference, { settled: reference }).settledMean, 0)
})

test('pictures or a mask of another size are refused', () => {
  const [small, large] = [picture(4, () => 0), picture(5, () => 0)]
  assert.throws(() => judgeShot(small, large), /BENCH_GHOST_SIZE/)
  assert.throws(() => judgeShot(large, large, { settled: small }), /BENCH_GHOST_SIZE/)
  assert.throws(() => judgeShot(large, large, { mask: new Uint8Array(24) }), /BENCH_GHOST_SIZE/)
})

/** A frame's numbers: its mean and p95, and its error inside the mask and settled where given. */
const frame = (
  at: number,
  m: number,
  p95: number,
  inMask: number | null = null,
  settledMean: number | null = null,
): JudgedFrame => ({ frame: at, error: { mean: m, p95, worst: 1, inMask, settledMean } })

test('a path spreads its frames’ numbers, those it has, and ranks its frames worst first', () => {
  const path = judgePath([
    frame(10, 0.25, 0.5, 0.5),
    frame(11, 0.75, 0.875, null, 0.125),
    frame(12, 0.5, 0.625, 0.25),
    frame(13, 0.75, 1),
  ])
  assert.deepEqual(path, {
    frames: 4,
    mean: { mean: 0.5625, p95: 0.75, worst: 0.75 },
    p95: { mean: 0.75, p95: 1, worst: 1 },
    inMask: { mean: 0.375, p95: 0.5, worst: 0.5 },
    settled: { mean: 0.125, p95: 0.125, worst: 0.125 },
    worstFrames: [11, 13, 12, 10],
  })
})

// Twenty frames of means 1/32 … 20/32: the nearest-rank 95th percentile is the 19th, not the worst.
test('a path’s 95th percentile over its frames is the nearest rank, below its worst', () => {
  const path = judgePath(Array.from({ length: 20 }, (_, f) => frame(f, (f + 1) / 32, 0.5)))
  assert.deepEqual(path.mean, { mean: 10.5 / 32, p95: 19 / 32, worst: 20 / 32 })
  assert.equal(path.inMask, null)
  assert.deepEqual(path.worstFrames.slice(0, 3), [19, 18, 17])
  assert.throws(() => judgePath([]), /BENCH_GHOST_EMPTY/)
})
