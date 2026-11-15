/**
 * Where a chart's boxes stand on its screen (#1598), known exactly from the pose: the pixels a box
 * covers — its corners projected through the camera of that pose, their convex hull filled. What a
 * ghost proof reads its wake by (`tests/gpu/ghost/wake.ts`) and a contact sheet outlines the mover
 * with (`sheet.ts`). Masks lay the bottom row first, a byte a pixel.
 */
import type { ChartBox, ChartPose, Vec3 } from './chart.ts'
import {
  crossVector3,
  dotVector3,
  normalizeVector3,
  subVector3,
} from '../../../packages/math/src/vector/vector.ts'
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

/** An image of a chart: its size in pixels and the camera's vertical field in degrees. */
export interface Screen {
  width: number
  height: number
  fov: number
}

/** The world's up, the camera's up as it looks at its target. */
const UP = [0, 1, 0]

/** The screen point of a world point seen by a camera at `pose` looking at its target, the
 *  world's up its up: column and row from the bottom left, in pixels; none at or behind its eye. */
function projector({ width, height, fov }: Screen, { eye, target }: ChartPose) {
  const forward = subVector3(new Float64Array(3), target, eye)
  normalizeVector3(forward)
  const right = crossVector3(new Float64Array(3), forward, UP)
  normalizeVector3(right)
  const up = crossVector3(new Float64Array(3), right, forward)
  const slope = perspectiveSlope(fov),
    aspect = width / height
  const d = new Float64Array(3)
  return (point: Vec3): [number, number] | null => {
    subVector3(d, point, eye)
    const depth = dotVector3(d, forward)
    if (depth <= 1e-3) return null
    return [
      ((dotVector3(d, right) / (depth * slope * aspect) + 1) / 2) * width,
      ((dotVector3(d, up) / (depth * slope) + 1) / 2) * height,
    ]
  }
}

/** The convex hull of `points`, counter-clockwise (the monotone chain). */
function hull(points: [number, number][]) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (o: number[], a: number[], b: number[]) =>
    (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!)
  const chain = (list: [number, number][]) => {
    const kept: [number, number][] = []
    for (const p of list) {
      while (kept.length >= 2 && turn(kept.at(-2)!, kept.at(-1)!, p) <= 0) kept.pop()
      kept.push(p)
    }
    return kept.slice(0, -1)
  }
  return [...chain(sorted), ...chain(sorted.reverse())]
}

/** The span of pixels `values` reach, held to the image's `size`. */
const span = (values: number[], size: number): [number, number] => [
  clamp(Math.floor(minOf(values)), 0, size - 1),
  clamp(Math.ceil(maxOf(values)), 0, size - 1),
]

/** Marks in `mask` the pixels whose centre the boxes cover at `pose`; a box reaching behind the eye
 *  is left out. */
export function cover(
  screen: Screen,
  pose: ChartPose,
  boxes: readonly ChartBox[],
  mask: Uint8Array,
) {
  const { width, height } = screen
  const project = projector(screen, pose)
  for (const { centre: c, half: h } of boxes) {
    const corners: [number, number][] = []
    for (let k = 0; k < 8; k++) {
      const [sx, sy, sz] = [k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1]
      const at = project([c[0] + sx * h[0], c[1] + sy * h[1], c[2] + sz * h[2]])
      if (at) corners.push(at)
    }
    if (corners.length < 8) continue
    const polygon = hull(corners)
    const [x0, x1] = span(
      polygon.map(([x]) => x),
      width,
    )
    const [y0, y1] = span(
      polygon.map(([, y]) => y),
      height,
    )
    // Each edge's run and start, worked out once a box: a pixel's centre is inside where it lies
    // on the left of every edge, the hull counter-clockwise.
    const edges = new Float64Array(4 * polygon.length)
    polygon.forEach((a, i) => {
      const b = polygon[(i + 1) % polygon.length]!
      edges.set([b[0] - a[0], b[1] - a[1], a[0], a[1]], 4 * i)
    })
    const inside = (x: number, y: number) => {
      for (let e = 0; e < edges.length; e += 4)
        if (!(edges[e]! * (y - edges[e + 3]!) - edges[e + 1]! * (x - edges[e + 2]!) >= 0))
          return false
      return true
    }
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) if (inside(x + 0.5, y + 0.5)) mask[y * width + x] = 1
  }
  return mask
}

/** The pixels the boxes cover at `pose`, a fresh mask. */
export const coverOf = (screen: Screen, pose: ChartPose, boxes: readonly ChartBox[]) =>
  cover(screen, pose, boxes, new Uint8Array(screen.width * screen.height))
