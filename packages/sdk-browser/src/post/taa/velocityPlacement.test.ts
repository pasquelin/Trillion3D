// A placement's motion in the velocity stage, run in JavaScript from the shipped text: measured from its two poses, whatever its size.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_VELOCITY_WGSL } from './surfaceVelocityWgsl.ts'
import { IDENTITY_MATRIX4, multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../../materials/texture/shaderRunBuiltins.fixture.ts'
import { doubleWords, poseTexel } from '../../geometry/dag/worlds/worldPoses.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { transformAffinePoint } from '../../../../math/src/vector/vector.ts'
import { worldToRenderOrigin } from '../../../../math/src/projection/renderOrigin.ts'

/** Two record tables of one placement, its pose now and before (`poseTexel` reads them). */
const poses = { now: { pose: [...IDENTITY_MATRIX4] }, before: { pose: [] as number[] } }

// Every surface's own motion is measured whatever its size on the screen, as the visibility buffer's
// are (the per-object size option is gone): a placement whose pose moved draws its motion, from its
// two poses (`placementMotion`), and a still one leaves its texel to the camera's motion.
test('a placement whose pose moved is measured by its motion, whatever its size; a still one is not', () => {
  const moved = new Array(16).fill(0).map((_, at) => (at % 5 === 0 ? 1 : at === 12 ? 0.5 : 0))
  for (const before of [moved, [...IDENTITY_MATRIX4]]) {
    poses.before.pose = before
    const run = shaderRun<{
      drawsMotion: (id: number) => boolean
      surfaceMotion: (screen: number[], z: number, id: number, moves: boolean) => number[]
    }>(SURFACE_VELOCITY_WGSL, ['drawsMotion', 'surfaceMotion'], {
      view: {
        eye: [0, 0, 0, 0],
        radius: [0, 0, 1, 0],
        params: [0, 0, 1, 0],
        render: [8, 8, 0.125, 0.125],
        exactEye: [
          [0, 0, 0, 0],
          [0, 0, 0, 0],
        ],
        prevViewProj: builtins.mat4x4f(...IDENTITY_MATRIX4),
        invViewProj: builtins.mat4x4f(...IDENTITY_MATRIX4),
        // The camera not told to have stood: its motion is the matrices' (`cameraMotion`).
        draws: [0, 0, 0, 0],
      },
      pages: new Proxy([], { get: () => ({ deformOutput: 0, placement: 0 }) }),
      worlds: poses.now,
      previous: poses.before,
      textureLoad: (table: unknown, at: number[]) => poseTexel(table, at[0]),
    })
    const moves = before === moved
    assert.equal(run.drawsMotion(1), moves)
    const [vx] = run.surfaceMotion([0.25, 0.25], 0.5, 1, run.drawsMotion(1))
    assert.equal(Math.abs(vx) > 1e-6, moves, 'a moving object is measured by its motion')
  }
})

// The velocity takes a placement's motion from its two poses in the cut's tables (`placementMotion`)
// where a CPU mirror of every root once wrote it: the same `previous · current⁻¹`, anchored at the
// eye — its translation `M · (eye, 1) − eye` —, here computed in doubles as that mirror did, against
// the shader's single-precision product of the worlds taken at the eye.
test('a placement’s motion from its two poses is previous · current⁻¹ at the eye, turned, scaled and moved far', () => {
  const pose = (angle: number, scale: number, t: number[]) => {
    const c = Math.cos(angle) * scale,
      s = Math.sin(angle) * scale
    return [c, 0, -s, 0, 0, scale, 0, 0, s, 0, c, 0, t[0], t[1], t[2], 1]
  }
  const eye = [1234.5, -20.25, 98765.125]
  const eyeWords = [
    [...doubleWords(eye[0]), ...doubleWords(eye[1])],
    [...doubleWords(eye[2]), 0, 0],
  ]
  for (const [now, before] of [
    [pose(0.2, 1, [1240, -18, 98770]), pose(0.25, 1, [1241, -18, 98769.5])],
    [pose(1.1, 2.5, [1200, -25, 98700]), pose(1.0, 2.5, [1199.75, -25.5, 98700.25])],
  ]) {
    poses.now.pose = now
    poses.before.pose = before
    const { placementMotion } = shaderRun<{ placementMotion: (w: number) => { m: number[][] } }>(
      SURFACE_VELOCITY_WGSL,
      ['placementMotion'],
      {
        view: { exactEye: eyeWords },
        worlds: poses.now,
        previous: poses.before,
        textureLoad: (table: unknown, at: number[]) => poseTexel(table, at[0]),
      },
    )
    const inverse = new Float64Array(16),
      motion = new Float64Array(16),
      expected = new Float64Array(16)
    invertMatrix4(inverse, Float64Array.from(now))
    multiplyMatrix4(motion, Float64Array.from(before), inverse)
    transformAffinePoint(motion, motion, eye[0], eye[1], eye[2], 12)
    worldToRenderOrigin(expected, motion, eye, 0)
    const got = placementMotion(0).m.flat()
    for (let k = 0; k < 16; k++)
      assert.ok(
        Math.abs(got[k] - expected[k]) < 1e-4,
        `entry ${k}: ${got[k]} against ${expected[k]}`,
      )
  }
})

// A placement whose two poses are the same words moves nothing, and a singular one has no inverse to
// move by: both are the identity, exactly (`placementMotionAtEye`), where a product of a world and
// its inverse would leave rounding behind.
test('a placement that did not move, or whose world is singular, has exactly the identity for its motion', () => {
  const c = 1.7 * Math.cos(0.3),
    s = 1.7 * Math.sin(0.3)
  const turned = [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1.7, 0, 4.25, -2.5, 7.125, 1]
  const flat = [2, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1]
  for (const [now, before] of [
    [turned, turned],
    [flat, turned],
  ]) {
    poses.now.pose = now
    poses.before.pose = before
    const { placementMotion } = shaderRun<{ placementMotion: (w: number) => { m: number[][] } }>(
      SURFACE_VELOCITY_WGSL,
      ['placementMotion'],
      {
        view: {
          exactEye: [
            [0, 0, 0, 0],
            [0, 0, 0, 0],
          ],
        },
        worlds: poses.now,
        previous: poses.before,
        textureLoad: (table: unknown, at: number[]) => poseTexel(table, at[0]),
      },
    )
    assert.deepEqual(placementMotion(0).m.flat(), Array.from(IDENTITY_MATRIX4))
  }
})
