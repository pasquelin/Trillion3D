// The motion a layer drew (`layerMotionWgsl.ts`), run in JavaScript from the shipped text: the vertex
// stage takes its point to where it stood in the last image by its placement's two poses — the cut's
// worlds and the poses the last drawn frame drew, the record the velocity stage reads (`layerBefore`,
// `placementMotionAtEye`) — and the fragment gives the step between that and this image, in render
// pixels, `y` down (`layerMotionOf`); none where the poses cannot tell it or the last eye did not see it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { builtins } from '../materials/texture/shaderRunBuiltins.fixture.ts'
import { doubleWords, poseTexel } from '../geometry/dag/worlds/worldPoses.fixture.ts'
import { matrixAtRenderOrigin } from '../../../math/src/projection/renderOrigin.ts'
import { LAYER_MOTION_WGSL } from './layerMotionWgsl.ts'
import { NO_PLACEMENT } from './items.ts'
import { NO_LAYER_MOTION } from './responsive.ts'

type Run = {
  layerBefore: (placement: number, view: number[]) => number[]
  layerMotionOf: (view: number[], before: number[]) => number[]
}

/** A column-major pose: turned by `angle` about y, then moved to `t`. */
const pose = (angle: number, t: number[]) => {
  const c = Math.cos(angle),
    s = Math.sin(angle)
  return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, t[0], t[1], t[2], 1]
}
/** `m` (column-major) times the column `v`. */
const times = (m: ArrayLike<number>, v: number[]) =>
  [0, 1, 2, 3].map((r) => v.reduce((sum, value, c) => sum + m[c * 4 + r]! * value, 0))
/** A camera at `eye` looking down −z, its perspective of 90° on a square image. */
const viewProjection = (eye: number[]) => [
  ...[1, 0, 0, 0],
  ...[0, 1, 0, 0],
  ...[0, 0, -1.0002, -1],
  ...[-eye[0], -eye[1], 1.0002 * eye[2] - 0.20002, eye[2]],
]
const RENDER = [64, 64, 1 / 64, 1 / 64]
/** The motion in render pixels, `y` down, of a point at `now` this image and `then` the last. */
const pixels = (vpNow: number[], vpThen: number[], now: number[], then: number[]) => {
  const a = times(vpNow, now),
    b = times(vpThen, then)
  return [0, 1].map((k) => (a[k] / a[3] - b[k] / b[3]) * (k ? -0.5 : 0.5) * RENDER[k])
}

/** The text run over the pose of placement 0 now and in the last drawn frame, this image's eye and
 *  view-projection and the last's, both anchored at the eye as the pass writes them. */
function runAt(now: number[], then: number[], eye: number[], vpNow: number[], vpThen: number[]) {
  const anchor = eye.map(Math.fround),
    anchored = (vp: number[]) =>
      builtins.mat4x4f(...matrixAtRenderOrigin(new Float64Array(16), vp, anchor))
  return shaderRun<Run>(LAYER_MOTION_WGSL, ['layerBefore', 'layerMotionOf'], {
    layerMotionView: {
      now: anchored(vpNow),
      before: anchored(vpThen),
      render: RENDER,
      eye: [...anchor, 0],
      exactEye: [
        [...doubleWords(eye[0]), ...doubleWords(eye[1])],
        [...doubleWords(eye[2]), 0, 0],
      ],
    },
    worlds: { pose: now },
    previous: { pose: then },
    textureLoad: (table: unknown, at: number[]) => poseTexel(table, at[0]),
  })
}

const near = (actual: number[], expected: number[], what: string) =>
  assert.ok(
    actual.every((v, k) => Math.abs(v - expected[k]) < 2e-3),
    `${what}: ${actual} against ${expected}`,
  )

test("a layer's motion is its placement's, read from the poses the last drawn frame drew, anchored at the eye far from the origin", () => {
  const eye = [1234.5, 2.25, -3000.125],
    eyeThen = [1234.25, 2.25, -3000.375]
  const vpNow = viewProjection(eye),
    vpThen = viewProjection(eyeThen)
  const local = [0.5, 0.25, -0.5, 1]
  const now = pose(0.3, [1236, 2, -3006]),
    then = pose(0.25, [1235.5, 2, -3006.25])
  const run = runAt(now, then, eye, vpNow, vpThen)
  const at = times(now, local)
  const before = run.layerBefore(0, at.slice(0, 3))
  near(
    run.layerMotionOf(at.slice(0, 3), before),
    pixels(vpNow, vpThen, at, times(then, local)),
    'the car moved and turned, the camera with it',
  )
  // The same placement standing: the camera's motion alone, exactly the identity's step.
  const still = runAt(now, now, eye, vpNow, vpThen)
  near(
    still.layerMotionOf(at.slice(0, 3), still.layerBefore(0, at.slice(0, 3))),
    pixels(vpNow, vpThen, at, at),
    'the shop window stood',
  )
})

test('a layer the poses cannot tell, or a point the last eye saw behind it, draws no motion', () => {
  const eye = [0, 0, 0],
    vp = viewProjection(eye)
  const run = runAt(pose(0, [0, 0, -5]), pose(0, [0, 0, -5]), eye, vp, vp)
  // Deformed, moved by an offset, or of no placement of the cut: the vertex hands down none.
  const none = run.layerBefore(NO_PLACEMENT, [0, 0, -5])
  assert.deepEqual(none, [0, 0, 0, 0])
  assert.deepEqual(run.layerMotionOf([0, 0, -5], none), [NO_LAYER_MOTION, NO_LAYER_MOTION])
  // A placement that came from behind the camera: the last image saw it behind its eye.
  const behind = runAt(pose(0, [0, 0, -5]), pose(0, [0, 0, 5]), eye, vp, vp)
  const then = behind.layerBefore(0, [0, 0, -5])
  assert.ok(then[3] <= 0, `behind the last eye: w ${then[3]}`)
  assert.deepEqual(behind.layerMotionOf([0, 0, -5], then), [NO_LAYER_MOTION, NO_LAYER_MOTION])
})
