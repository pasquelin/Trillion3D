// Where a still point is read in the last image (`stillPast`), the one reading the screen hits of the bounce, the reflections and
// the translucent surfaces and the reflections' histories share, run in JavaScript by `shaderRun`: its device position in the last
// image less the last image's jitter, plus this image's — under a still camera, the position it was found at.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { STILL_PAST_WGSL } from './vectorsWgsl.ts'

const run = (jitter: number[]) =>
  shaderRun<{ stillPast: (clip: number[]) => number[] }>(STILL_PAST_WGSL, ['stillPast'], {
    reflectionView: { jitter },
  })
const near = (a: readonly number[], b: readonly number[], what: string) =>
  a.forEach((v, k) => assert.ok(Math.abs(v - b[k]!) < 1e-9, `${what}: ${a} against ${b}`))

test('a still hit is read in the last image where it was found, the change of sub-pixel jitter between the two images taken out', () => {
  // A point at the device position (0.5, 0.25) unjittered, clip w 2: the last image, drawn with the jitter (0.03, 0.04), put it at
  // (0.53, 0.29); this image, with (0.02, -0.01), at (0.52, 0.24), where its ray found it.
  const clip = [2 * 0.53, 2 * 0.29, 1, 2]
  near(run([0.02, -0.01, 0.03, 0.04]).stillPast(clip), [0.52, 0.24], 'jittered')
  // Without a jitter, where the last view-projection puts it.
  near(run([0, 0, 0, 0]).stillPast(clip), [0.53, 0.29], 'steady')
  // The same jitter in both images: no change, where the last view-projection puts it.
  near(run([0.03, 0.04, 0.03, 0.04]).stillPast(clip), [0.53, 0.29], 'unchanged')
})
