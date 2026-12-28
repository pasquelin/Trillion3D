// A surface that moves by itself keeps its light in the last lit image reduced for the screen's indirect light (`prevFrameWgsl.ts`):
// the last image's colour is weighed by how near the point its depth shows there lies to where the surface STOOD then, its vector and
// its depth step taken off, not to where the surface is now, which its own motion parts from it. Weighed against its place now, a
// lamp-lit block that crossed a tenth of the screen in an image bounced no light at all, and a slower one bounced less the faster it
// went (#1679, the screen traces' ghost proof, `tests/gpu/ghost/screen-trace.gpu.ts`, its object cases).
//
// Mutant, red: `reductionFirstColor` weighs against the point now —
//   in `prevFrameWgsl.ts`, the condition `!hasOwnMotion(words.r)` of `reductionStoodAt` replaced by `true`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { STILL } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { VECTOR_CODEC_WGSL } from '../../post/taa/velocityWgsl.ts'
import { prevFrameFirstWgsl } from './prevFrameWgsl.ts'
import { DEPTH, PIXEL, scope, SIDE, texture, type V } from './screenSpaceRun.fixture.ts'

const { encodeOwnVector, withDepthStep } = shaderRun<{
  encodeOwnVector: (motion: V, moves: boolean) => number
  withDepthStep: (word: number, step: number) => number
}>(VECTOR_CODEC_WGSL, ['encodeOwnVector', 'withDepthStep'], {})

/** The reduction's colour, still camera, of a pixel whose surface moved by `motion` on the screen and `step` in depth since the last
 *  image, that image red with the depth `shown` where the surface stood and no surface's elsewhere. */
function reduced(motion: V, step: number, shown: number) {
  const stood = [PIXEL[0]! - (motion[0]! * SIDE) / 2, PIXEL[1]! + (motion[1]! * SIDE) / 2]
  return shaderRun<{ reductionFirstColor: (pixel: V) => { color: V } }>(
    prevFrameFirstWgsl(),
    ['reductionFirstColor'],
    {
      // The weight falls to none one unit of the world away.
      ...scope(STILL, 0, { pixelRadius: [0.005, 0, 0, 0] }),
      colorVectors: texture(() => [
        encodeOwnVector(motion, motion.some(Boolean) || step !== 0),
        withDepthStep(0, step),
        0,
        0,
      ]),
      colorImage: texture(() => [1, 0, 0, 1]),
      prevDepth: texture((at) => [
        at.every((lane, i) => lane === Math.round(stood[i]!)) ? shown : 0,
        0,
        0,
        0,
      ]),
    },
  ).reductionFirstColor(PIXEL).color
}

/** The screen a surface crosses, from right to left: three pixels of the image's eight, far from its fading borders at both ends. */
const CROSSED = -6 / SIDE

test('a surface that crossed the screen since the last image keeps the light it had there', () => {
  const still = reduced([0, 0], 0, DEPTH)[3]!
  const across = reduced([CROSSED, 0], 0, DEPTH)[3]!
  assert.ok(still > 0.99, `a still surface keeps its light whole: ${still}`)
  assert.ok(across > 0.95, `one that crossed the screen keeps ${across} of it`)
})

test('a surface that came nearer keeps its light, read at the depth it stood at', () => {
  const nearer = reduced([CROSSED, 0], 0.25, DEPTH - 0.25)[3]!
  assert.ok(nearer > 0.95, `it keeps ${nearer} of it`)
})

test('the light of another surface, shown where the moving one did not stand, is left out', () => {
  const other = reduced([CROSSED, 0], 0, DEPTH - 0.45)[3]!
  assert.ok(other < 0.9, `a surface at another depth gives ${other}`)
})
