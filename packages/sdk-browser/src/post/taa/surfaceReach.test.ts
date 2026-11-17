// How far past a surface's edge the resolve can carry its colour (#1598, `TAA_SURFACE_REACH`): what
// a ghost proof leaves out round a moving silhouette (`tests/gpu/ghost/wake.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { TAA_SURFACE_REACH, taaReachPixels } from './resolveWgsl.ts'
import { taaJitter } from './jitter.ts'

test('the resolve carries a surface two render pixels past its edge, in whole display pixels', () => {
  assert.equal(TAA_SURFACE_REACH, 2)
  assert.equal(taaReachPixels(320, 320), 2, 'native: two pixels')
  assert.equal(taaReachPixels(1639, 3132), 4, 'about half a side: 3.8, four pixels')
})

test('a jitter offset stays within the half pixel the reach counts', () => {
  const out = new Float64Array(2)
  for (let sample = 0; sample < 64; sample++) {
    taaJitter(sample, out)
    assert.ok(Math.abs(out[0]!) < 0.5 && Math.abs(out[1]!) < 0.5, `sample ${sample}`)
  }
})
