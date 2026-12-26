// The scene of the thin water's cost (`bench/dawn/costs/thinWaterCost.ts`): a rough bed under a sun and a sky, a post planted in it and
// thin water over it, cut to a share of the view. The camera is fixed: the view of every share is the same, but for the water.
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'

/** Where the camera stands and what it looks at: 45 degrees down, the horizon out of the view. */
export const LOOK = { eye: [0, 5, 5], at: [0, 0, 0] } as const
export const FIELD = 50

/** The size the shares are counted at, pixel by pixel. */
export const COVERAGE_SIZE = [960, 540] as const

/** The water's cases, by the share of the view its surface covers: `out` is the whole view's water, behind the camera; `none` the floor of
 *  the measure, no water in the scene. Played in this order: `none` stands before `out`, as a water in view swapped at once for one out of
 *  it leaves the translucent light volume running (#1812). */
export const CASES = { sixteenth: 1 / 16, quarter: 1 / 4, whole: 1, none: 0, out: 0 } as const
export type Case = keyof typeof CASES

/** How far behind the camera the water of `out` lies, in metres. */
export const BEHIND = 60

type Point = readonly [number, number]

/** The point of the ground (`x`, `z`) on the view, each side of it from -1 to 1. */
function viewed(x: number, z: number, aspect: number): Point {
  // The camera looks 45 degrees down along -z: its axes are known without a matrix.
  const [, height, back] = LOOK.eye,
    away = back - z,
    depth = (away + height) * Math.SQRT1_2,
    up = (away - height) * Math.SQRT1_2,
    slope = perspectiveSlope(FIELD)
  return [x / (depth * slope * aspect), up / (depth * slope)]
}

/** The part of the convex `shape` on the kept side of one edge of the view. */
const clipped = (shape: Point[], axis: 0 | 1, sign: 1 | -1) =>
  shape.flatMap((from, i) => {
    const to = shape[(i + 1) % shape.length]!,
      [a, b] = [1 - sign * from[axis], 1 - sign * to[axis]],
      kept: Point[] = a >= 0 ? [from] : []
    if (a >= 0 === b >= 0) return kept
    const t = a / (a - b)
    return [...kept, [from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1])] as Point]
  })

/** The share of a view of `aspect` that a square of `side` metres covers, centred where the camera looks, on the ground. */
export function shareOf(side: number, aspect: number) {
  const half = side / 2
  // Nearer than this the ground is behind the camera, far under the view.
  const near = Math.min(half, LOOK.eye[2])
  let shape: Point[] = [
    viewed(-half, -half, aspect),
    viewed(half, -half, aspect),
    viewed(half, near, aspect),
    viewed(-half, near, aspect),
  ]
  for (const axis of [0, 1] as const)
    for (const sign of [1, -1] as const) shape = clipped(shape, axis, sign)
  const doubled = shape.reduce((sum, [x, y], i) => {
    const [u, v] = shape[(i + 1) % shape.length]!
    return sum + x * v - u * y
  }, 0)
  return Math.abs(doubled) / 8
}

/** The widest water of the measure, in metres: it passes every edge of a 16:9 view by a metre at least. */
const WHOLE = 26

/** The side of the square of water that covers `share` of the view, in metres. */
export function sideOf(share: number, aspect: number) {
  if (share >= 1) {
    if (shareOf(WHOLE, aspect) < 1 - 1e-9)
      throw new Error(`a view of aspect ${aspect.toFixed(2)} is wider than the water`)
    return WHOLE
  }
  let [low, high] = [0, WHOLE]
  for (let step = 0; step < 40; step++) {
    const middle = (low + high) / 2
    if (shareOf(middle, aspect) < share) low = middle
    else high = middle
  }
  return high
}

/** The stones of the bed, each its place and its radius, the same at every run: a jittered grid over the whole water. */
export function stones() {
  const placed: { x: number; z: number; radius: number }[] = []
  let seed = 7
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let x = -12; x <= 12; x += 1.5)
    for (let z = -12; z <= 4; z += 1.5)
      placed.push({ x: x + next(), z: z + next(), radius: 0.15 + 0.35 * next() })
  return placed
}
