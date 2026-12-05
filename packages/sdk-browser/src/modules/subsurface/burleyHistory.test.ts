// The sampled scattering's quality history is read where the texel's surface stood in the last image (`sssHistory`), run in
// JavaScript from the shipped text: a still point behind the last image's eye stood nowhere in it, and its division by w would mirror
// it onto another surface's history (#1676). It reads none; a point in front of the eye reads its own place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { SSS_SAMPLED_WGSL } from './burleyWgsl.ts'

const SIDE = 16
const diagonal = (...d: number[]) =>
  new Mat([d[0]!, 0, 0, 0, 0, d[1]!, 0, 0, 0, 0, d[2]!, 0, 0, 0, 0, d[3]!])
/** The camera's motion: none, or one that puts every point behind the last eye at its own depth (w = -1). */
const STILL = diagonal(1, 1, 1, 1)
const BEHIND = diagonal(1, 1, -1, -1)
const HISTORY = [1, 2, 3, 4]

const historyOf = (clip: Mat) =>
  shaderRun<{ sssHistory: (uv: number[]) => { value: number[]; off: boolean } }>(
    SSS_SAMPLED_WGSL,
    ['sssHistory'],
    {
      view: {
        sub: [SIDE, SIDE, SIDE, SIDE],
        scene: [0, 0, SIDE, SIDE],
        clip,
        jitter: [0, 0, 0, 0],
      },
      hizOpaqueDepth: () => 0.5,
      vectors: { size: [SIDE, SIDE], load: () => [0, 0, 0, 0] },
      texC: { size: [SIDE, SIDE], load: () => HISTORY },
    },
  ).sssHistory([2.5 / SIDE, 1.5 / SIDE])

test('the quality history of a still point behind the last eye is none; in front of it, its own place', () => {
  assert.deepEqual(historyOf(BEHIND), { value: [0, 0, 0, 0], off: true })
  assert.deepEqual(historyOf(STILL), { value: HISTORY, off: false })
})
