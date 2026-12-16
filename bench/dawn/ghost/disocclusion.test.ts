// The disocclusion mask on depth views whose answer is known by construction: a square that moved
// before a still camera leaves the two places it was not in both frames; a still world under a
// camera that moved flags only what came into the picture, not a floor at a grazing angle nor a
// silhouette under a sub-pixel move; the tolerance is relative; a sky behind the camera is new.
import test from 'node:test'
import assert from 'node:assert/strict'
import { perspectiveProjection } from '../../../packages/math/src/projection/camera.ts'
import { DEPTH_TOLERANCE, disocclusionMask, type DepthView } from './disocclusion.ts'
import { translation } from '../../../packages/math/src/matrix/matrix4.fixture.ts'

/** The engine's perspective of a 90° vertical field at `aspect`. */
const perspective = (aspect: number) =>
  perspectiveProjection(new Float64Array(16), 90, aspect, 0.1, 1)
/** The view of a camera at `eye` looking down −z, column-major. */
const at = ([x, y, z]: number[]) => translation(-x, -y, -z)

/** A `w × h` depth view from a camera at `eye` looking down −z: each pixel's depth is what `hit`
 *  finds along the ray from `eye` through its centre, `direction` one metre ahead a step. */
function cast(w: number, h: number, eye: number[], hit: (eye: number[], d: number[]) => number) {
  const projection = perspective(w / h),
    depth = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const nx = (2 * x + 1) / w - 1,
        ny = 1 - (2 * y + 1) / h
      depth[y * w + x] = hit(eye, [nx / projection[0], ny / projection[5], -1])
    }
  return { width: w, height: h, depth, view: at(eye), projection } satisfies DepthView
}

/** The pixels of a `w × h` picture `inside` says are in, as a mask. */
function pixels(w: number, h: number, inside: (x: number, y: number) => boolean) {
  const mask = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = +inside(x, y)
  return mask
}

/** The flagged pixels of a mask, as `x,y` words, for a message. */
const flagged = (mask: Uint8Array, w: number) =>
  [...mask.keys()].filter((i) => mask[i]).map((i) => `${i % w},${Math.floor(i / w)}`)

/** A wall 20 m ahead of the camera's plane z = 0. */
const wall = (eye: number[]) => 20 + eye[2]

test('a square that moved before a still camera leaves where it was and where it came', () => {
  const square = (left: number): DepthView => {
    const covered = pixels(32, 32, (x, y) => x >= left && x < left + 8 && y >= 8 && y < 16)
    return {
      ...cast(32, 32, [0, 0, 0], wall),
      depth: Float32Array.from(covered, (s) => (s ? 10 : 20)),
    }
  }
  const mask = disocclusionMask(square(12), square(8))
  const inOne = (x: number, y: number) =>
    y >= 8 && y < 16 && ((x >= 8 && x < 12) || (x >= 16 && x < 20))
  assert.deepEqual(mask, pixels(32, 32, inOne), flagged(mask, 32).join(' '))
})

// Moved 2.5 m right before a wall 20 m away, a 90° camera of 64 columns sees the wall 4 columns
// further left: the 4 columns on the right were not in the picture.
test('a camera that moved sideways flags the columns that came into the picture, no other', () => {
  const mask = disocclusionMask(cast(64, 64, [2.5, 0, 0], wall), cast(64, 64, [0, 0, 0], wall))
  assert.deepEqual(
    mask,
    pixels(64, 64, (x) => x >= 60),
    flagged(mask, 64).join(' '),
  )
})

/** A plate 10 m ahead, 5 m square, its edges on pixel boundaries seen from the origin; the wall
 *  behind it. */
const plate = (eye: number[], d: number[]) => {
  const ahead = 10 + eye[2],
    x = eye[0] + ahead * d[0],
    y = eye[1] + ahead * d[1]
  return x >= -2.5 && x < 2.5 && y >= -2.5 && y < 2.5 ? ahead : wall(eye)
}

// A 0.078 m step moves the plate a quarter pixel and the wall an eighth: the plate's edge pixels
// land between a plate and a wall pixel, where only the nearest pixel tells the plate.
test('a silhouette under a sub-pixel camera move is not torn', () => {
  const mask = disocclusionMask(
    cast(64, 64, [0.078125, 0, 0], plate),
    cast(64, 64, [0, 0, 0], plate),
  )
  assert.deepEqual(flagged(mask, 64), [])
})

/** A floor 1 m below the camera; the sky above the horizon. */
const floor = (eye: number[], d: number[]) => (d[1] < 0 ? (-1 - eye[1]) / d[1] : Infinity)

// Walking 1 m forward over a floor, every floor point lands nearer the horizon between two rows
// whose depths differ by up to three times: only the inverse depth interpolated between them,
// affine on a plane, finds it again.
test('a floor seen at a grazing angle under a forward step is not torn', () => {
  const mask = disocclusionMask(cast(64, 64, [0, 0, -1], floor), cast(64, 64, [0, 0, 0], floor))
  assert.deepEqual(flagged(mask, 64), [])
})

test('depths agree within the tolerance of the farther one; a sky and a surface never', () => {
  const still = (depth: number[]): DepthView => ({
    ...cast(8, 1, [0, 0, 0], wall),
    depth: Float32Array.from(depth),
  })
  const before = still([20, 20, 20, Infinity, Infinity, 20, 20, 20])
  const now = still([20 * (1 + DEPTH_TOLERANCE * 0.75), 20.5, Infinity, Infinity, 20, 0, 20, 20])
  assert.deepEqual(disocclusionMask(now, before), Uint8Array.of(0, 1, 1, 0, 1, 1, 0, 0))
  assert.deepEqual(disocclusionMask(now, before, 0.05), Uint8Array.of(0, 0, 1, 0, 1, 1, 0, 0))
})

// Turned half a circle, the camera looks at the sky that was behind it: a direction behind the
// camera is never matched, even sky against sky.
test('what was behind the camera is new; the same sky from the same camera is not', () => {
  const sky = (view: number[]): DepthView => ({
    ...cast(8, 8, [0, 0, 0], () => Infinity),
    view,
  })
  const turned = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1]
  const ahead = [...at([0, 0, 0])]
  assert.deepEqual(disocclusionMask(sky(ahead), sky(turned)), new Uint8Array(64).fill(1))
  assert.deepEqual(disocclusionMask(sky(ahead), sky(ahead)), new Uint8Array(64))
})

test('a depth not of its picture’s size, or a projection whose w reads x, is refused', () => {
  const view = cast(4, 4, [0, 0, 0], wall)
  assert.throws(
    () => disocclusionMask({ ...view, depth: new Float32Array(15) }, view),
    /BENCH_GHOST_SIZE/,
  )
  const leaning = Float64Array.from(view.projection)
  leaning[3] = 0.5
  assert.throws(
    () => disocclusionMask(view, { ...view, projection: leaning }),
    /BENCH_GHOST_PROJECTION/,
  )
})
