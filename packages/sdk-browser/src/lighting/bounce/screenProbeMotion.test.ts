// The screen probes' motion of a surface that moves by itself (`spMotionOf`): where its own point stood, the change of jitter
// between the two images taken out.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { spCommon } from './screen/commonWgsl.ts'
import { spVectors } from './screen/vectorsWgsl.ts'
import { SCREEN_PROBE_FLAGS } from './screen/screenProbeLayout.ts'

/** This image is drawn jittered by (1/128, -1/256) of the device, the last by (-1/128, 3/256) — a quarter and an eighth of a pixel of 64
 *  —, the camera still between them: each view-projection is the identity moved by its image's jitter, `previous` the last one's
 *  inverse. `vector` is what the velocity stage drew at the pixel for a surface that moves by itself (a deformed or moved placement). */
const JITTER = [1 / 128, -1 / 256, -1 / 128, 3 / 256]
const shifted = (x: number, y: number) =>
  builtins.mat4x4f(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, 0, 1)
let vector = [0, 0]
const { encodeOwnVector, spMotionOf } = shaderRun<{
  encodeOwnVector: (v: number[], own: boolean) => number
  spMotionOf: (
    pixel: number[],
    P: number[],
    camera: number[],
  ) => { ndc: number[]; speed: number; before: number[] }
}>(wgslModule(spCommon([4, 2]), spVectors(9)), ['encodeOwnVector', 'spMotionOf'], {
  sp: {
    size: [64, 64, 16, 0],
    mode: [0, 0, SCREEN_PROBE_FLAGS.velocity, 0],
    previous: shifted(-JITTER[2]!, -JITTER[3]!),
  },
  reflectionView: {
    viewProj: shifted(JITTER[0]!, JITTER[1]!),
    radianceViewProj: shifted(JITTER[2]!, JITTER[3]!),
    jitter: JITTER,
  },
  sceneVectors: {},
  textureLoad: () => [encodeOwnVector(vector, true), 0, 0, 0],
})

/** The point this image draws at `at` (pixels of 64) of the pixel (32, 32), at depth 0.5, and where a still point there is read in the
 *  last image (`stillPast`: its device position in the last image, the last jitter off and this one on — its own position here). */
const seenAt = (at: number[]) => {
  const ndc = [at[0]! / 32 - 1, 1 - at[1]! / 32]
  return { P: [ndc[0]! - JITTER[0]!, ndc[1]! - JITTER[1]!, 0.5], still: ndc }
}
const near = (a: number[], b: number[], within: number) =>
  a.every((v, i) => Math.abs(v - b[i]!) <= within)

test('a surface that moves by itself but stands reads no speed whatever the jitter of either image, and is read where a still one would be', () => {
  vector = [0, 0]
  // Its pixel's centre, as a probe or a pixel's history is placed, and a screen hit that crossed the pixel off its centre.
  for (const at of [
    [32.5, 32.5],
    [32.8, 32.3],
  ]) {
    const { P, still } = seenAt(at)
    const motion = spMotionOf([32, 32], P, still)
    assert.ok(
      motion.speed < 1e-6,
      `at ${at}: ${motion.speed}, the change of jitter or the pixel's centre read as a motion`,
    )
    assert.ok(near(motion.before, P, 1e-6), `at ${at}: it stood where it is: ${motion.before}`)
    assert.ok(near(motion.ndc, still, 1e-6), `at ${at}: read where a still point is: ${motion.ndc}`)
  }
})

test('a surface that moves by itself keeps the whole of its own motion and no more, whatever the jitter of either image', () => {
  // A tenth of the device to the right since the last image: it stood a tenth to the left.
  vector = [0.1, 0]
  const { P, still } = seenAt([32.8, 32.3])
  const motion = spMotionOf([32, 32], P, still)
  assert.ok(Math.abs(motion.speed - 0.1) < 1e-4, `its speed: ${motion.speed}`)
  assert.ok(
    near(motion.before, [P[0]! - 0.1, P[1]!, 0.5], 1e-4),
    `where it stood: ${motion.before}`,
  )
  assert.ok(near(motion.ndc, [still[0]! - 0.1, still[1]!], 1e-4), `where it is read: ${motion.ndc}`)
})
