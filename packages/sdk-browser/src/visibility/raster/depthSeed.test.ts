// The hardware raster's depth seeded into the software raster's plane of keys (`depthSeed.ts`),
// run as shipped: each pixel's key the greater of the plane's and the bits of the hardware depth, a
// negative zero the far plane's. Defect this test catches: a seed that stores the hardware depth
// over a nearer software key (the main pass's keys lost to the post pass's seed), or one that takes
// a negative zero's bits for the greatest key (every software fragment behind it).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { depthSeedSource } from './depthSeed.ts'

/** A depth's key: its float's bits. */
const keyOf = (depth: number) => new Uint32Array(new Float32Array([depth]).buffer)[0]!

/** The key pixel (1, 0) of a 2 x 1 frame holds after the seed, the plane holding `key` there and
 *  the hardware raster's depth `depth`. */
function seeded(key: number, depth: number) {
  const work = [0, key]
  const run = shaderRun<{ seedPixel: (p: number[]) => void }>(depthSeedSource(), ['seedPixel'], {
    work,
    uni: { viewport: [2, 1] },
    hwDepth: { load: () => depth },
  })
  run.seedPixel([1, 0])
  assert.equal(work[0], 0, 'the other pixel is left as it was')
  return work[1]
}

test('the seed raises a key to the hardware depth where the hardware raster is the nearer, and only there', () => {
  assert.equal(seeded(0, 0.25), keyOf(0.25), 'an empty pixel takes the hardware depth')
  assert.equal(seeded(keyOf(0.25), 0.5), keyOf(0.5), 'a nearer hardware surface raises the key')
  assert.equal(seeded(keyOf(0.5), 0.25), keyOf(0.5), 'a nearer software key stays')
  assert.equal(seeded(keyOf(0.5), 0.5), keyOf(0.5), 'a tie leaves the same word')
  assert.equal(seeded(keyOf(0.5), -0), keyOf(0.5), 'a negative zero is the far plane')
  assert.equal(seeded(0, -0), 0, 'a negative zero over the background leaves it')
})
