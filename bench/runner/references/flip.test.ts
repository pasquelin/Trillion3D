// The per-pixel LDR-FLIP map and what a judge reads of it: its mean is `flipMean`'s, bit for bit;
// it is zero where the pictures agree beyond the filters' reach; its nearest-rank quantile is
// `quantileOf`'s without a sort; its worst value and its mean inside a mask.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean, quantileOf } from '../../../packages/math/src/scalar/quantile.ts'
import { flipMap, flipMean, mapMeanIn, mapQuantile, mapWorst } from './flip.ts'
import { lcgRandom } from '../../../packages/math/src/sequence/random.ts'

/** A `w × h` RGBA8 picture whose pixel `(x, y)` is the grey `level(x, y)`. */
function picture(w: number, h: number, level: (x: number, y: number) => number) {
  const rgba = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const grey = level(x, y)
      rgba.set([grey, grey, grey, 255], (y * w + x) * 4)
    }
  return rgba
}

test('a picture against itself maps to zeros, one value a pixel, and flipMean is the map’s mean', () => {
  const ramp = picture(24, 16, (x, y) => (x * 9 + y * 5) % 256),
    other = picture(24, 16, (x, y) => (x * 7 + y * 11) % 256)
  const same = flipMap(ramp, ramp, 24, 16)
  assert.equal(same.length, 24 * 16)
  assert.ok(
    same.every((e) => e === 0),
    'no error anywhere',
  )
  assert.equal(mapWorst(same), 0)
  assert.equal(flipMean(ramp, other, 24, 16), mean(flipMap(ramp, other, 24, 16)), 'bit for bit')
})

// The filters reach 10 pixels (contrast) and 9 more (edges and points): a block's error stays
// near it, and a pixel 30 pixels away reads exactly what two equal pictures read there.
test('the map holds the error where the pictures differ, and none far from it', () => {
  const grey = picture(48, 48, () => 128),
    block = picture(48, 48, (x, y) => (x >= 4 && x < 8 && y >= 4 && y < 8 ? 200 : 128))
  const map = flipMap(grey, block, 48, 48),
    worst = map.indexOf(mapWorst(map))
  const [x, y] = [worst % 48, Math.floor(worst / 48)]
  assert.ok(x >= 4 && x < 8 && y >= 4 && y < 8, `the worst pixel (${x}, ${y}) is in the block`)
  assert.equal(map[40 * 48 + 40], 0, 'far from the block, no error')
  assert.ok(mapWorst(map) > 0.3, `the block is seen, ${mapWorst(map)}`)
})

/** `n` float32 values in [0, 1] from a fixed linear congruential sequence, with runs of ties, a
 *  zero and a one: every 16-bit bin of the high half holds several, so the low half decides. */
function values(n: number) {
  const out = new Float32Array(n)
  const random = lcgRandom(12345)
  for (let i = 0; i < n; i++) {
    const drawn = random()
    out[i] = i % 17 === 0 ? 0.6180339887 : drawn
  }
  out[3] = 0
  out[n - 2] = 1
  return out
}

test('the nearest-rank quantile of a map is quantileOf’s, exactly, ties and ends included', () => {
  const map = values(10007)
  for (const q of [1e-6, 0.01, 0.25, 0.5, 0.95, 0.999, 1])
    assert.equal(mapQuantile(map, q), quantileOf(map, q), `rank ${q}`)
  assert.equal(mapQuantile(map, 1), 1)
  assert.equal(mapQuantile(map, 1e-6), 0)
})

test('the quantile of a constant map is its value; an empty map or a rank outside (0, 1] is refused', () => {
  assert.equal(mapQuantile(new Float32Array(5000).fill(0.25), 0.95), 0.25)
  assert.equal(mapQuantile(new Float32Array(5000), 0.95), 0)
  assert.throws(() => mapQuantile(new Float32Array(0), 0.5), /BENCH_FLIP_RANK/)
  assert.throws(() => mapQuantile(new Float32Array(4), 0), /BENCH_FLIP_RANK/)
  assert.throws(() => mapQuantile(new Float32Array(4), 1.5), /BENCH_FLIP_RANK/)
})

test('the worst value of a map is found at either end; an empty map is 0', () => {
  assert.equal(mapWorst(Float32Array.of(0.75, 0.25, 0.5)), 0.75)
  assert.equal(mapWorst(Float32Array.of(0.25, 0.5, 0.875)), 0.875)
  assert.equal(mapWorst(new Float32Array(0)), 0)
})

test('the mean inside a mask reads only its pixels; an empty mask has none', () => {
  const map = Float32Array.of(0.5, 0.25, 1, 0, 0.75)
  assert.equal(mapMeanIn(map, Uint8Array.of(1, 0, 1, 0, 1)), 0.75)
  assert.equal(mapMeanIn(map, Uint8Array.of(0, 255, 0, 1, 0)), 0.125, 'any non-zero holds')
  assert.equal(mapMeanIn(map, new Uint8Array(5)), null)
  assert.throws(() => mapMeanIn(map, new Uint8Array(4)), /BENCH_FLIP_SIZE/)
})
