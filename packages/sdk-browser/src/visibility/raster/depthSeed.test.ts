// The hardware raster's depth seeded into the software raster's plane of keys (`depthSeed.ts`),
// run as shipped on the plane just cleared: each pixel's key the bits of the hardware depth there, a
// negative zero the far plane's. Defect this test catches: a seed that takes a negative zero's bits
// for the greatest key (every software fragment behind it), or that writes another pixel's word.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { depthSeedSource } from './depthSeed.ts'

/** A depth's key: its float's bits. */
const keyOf = (depth: number) => new Uint32Array(new Float32Array([depth]).buffer)[0]!

/** The plane of a 2 x 2 frame, cleared, after the seed of pixel (1, 0), the hardware raster's
 *  depth `depth` there. */
function seeded(depth: number) {
  const work = [0, 0, 0, 0]
  const run = shaderRun<{ seedPixel: (p: number[]) => void }>(depthSeedSource(), ['seedPixel'], {
    work,
    uni: { viewport: [2, 2] },
    hwDepth: { load: (p: number[]) => (p[0] === 1 && p[1] === 0 ? depth : 1) },
  })
  run.seedPixel([1, 0])
  return work
}

test('the seed writes a pixel the key of the hardware depth there, a negative zero the far plane', () => {
  assert.deepEqual(seeded(0.25), [0, keyOf(0.25), 0, 0], 'the pixel alone takes the depth')
  assert.deepEqual(seeded(0.5), [0, keyOf(0.5), 0, 0])
  assert.deepEqual(seeded(0), [0, 0, 0, 0], 'the far plane leaves the background')
  assert.deepEqual(seeded(-0), [0, 0, 0, 0], 'a negative zero is the far plane')
})
