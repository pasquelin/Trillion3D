// The lighting's view words of the raster jitter (`viewJitterWords`): rows down, as develop writes them — a jitter
// lent with a vertical offset of zero (a reference of `factor: 1`, its one sample at the pixel's centre; the temporal
// pass's Halton set never draws one) holds −0 —, and a steady image, handed no jitter, +0.
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewJitterWords } from './jitterWords.ts'

test('a jitter lent with a y offset of 0 (a reference of factor 1) holds −0, a steady image +0', () => {
  const sample = viewJitterWords([0.25, 0], [0, 0, 0, 0], 0, 3)
  assert.ok(
    Object.is(sample[1], -0),
    `the lent jitter's y word: ${Object.is(sample[1], 0) ? '+0' : sample[1]}`,
  )
  assert.deepEqual([sample[0], sample[3]], [0.25, 3])
  assert.ok(Object.is(viewJitterWords([0.25, 0.5])[1], -0.5))
  const steady = viewJitterWords(null)
  assert.ok(Object.is(steady[0], 0) && Object.is(steady[1], 0), 'the steady image: +0, +0')
})
