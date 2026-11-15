// Where a chart's motion moved its image (#1598), known exactly from the motion: the pixels its boxes
// (`GhostDressed.boxes`) cover at a pose — each box's corners projected through the camera of that pose,
// their convex hull filled —, how many images ago a pixel was last covered, and the regions a
// ghost proof reads: the wake (swept and left), the mover where it is, the rest of the room. Masks
// are in the capture's order, the bottom row first, a byte a pixel.
import type { ChartBox, ChartPose, Vec3 } from '../../../bench/kit/charts/chart.ts'
import {
  crossVector3,
  dotVector3,
  normalizeVector3,
  subVector3,
} from '../../../packages/math/src/vector/vector.ts'
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

/** The image a proof reads: its size in pixels and the camera's vertical field in degrees. */
export interface Screen {
  width: number
  height: number
  fov: number
}

/** The pixels around an edge an image may draw otherwise in motion than at rest — the temporal
 *  pass's jitter and filter reach two (`tests/gpu/taa/temporal-antialiasing.gpu.ts`) —, left out
 *  of the wake and of the room around a moving silhouette. */
const EDGE_PIXELS = 2

/** The most images back a pixel's age is told (`ages`): 255, never covered in them. */
export const AGES = 8
const NEVER = 255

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
function cover(screen: Screen, pose: ChartPose, boxes: readonly ChartBox[], mask: Uint8Array) {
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
    const inside = (x: number, y: number) =>
      polygon.every((a, i) => {
        const b = polygon[(i + 1) % polygon.length]!
        return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0
      })
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) if (inside(x + 0.5, y + 0.5)) mask[y * width + x] = 1
  }
  return mask
}

/** The pixels the boxes cover at `pose`, a fresh mask. */
export const coverOf = (screen: Screen, pose: ChartPose, boxes: readonly ChartBox[]) =>
  cover(screen, pose, boxes, new Uint8Array(screen.width * screen.height))

/** `mask` grown by `reach` pixels each way (a square), a fresh mask. */
export function grown({ width, height }: Screen, mask: Uint8Array, reach = EDGE_PIXELS) {
  const across = new Uint8Array(mask.length),
    out = new Uint8Array(mask.length)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let d = -reach; d <= reach; d++)
        if (mask[y * width + clamp(x + d, 0, width - 1)]) {
          across[y * width + x] = 1
          break
        }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let d = -reach; d <= reach; d++)
        if (across[clamp(y + d, 0, height - 1) * width + x]) {
          out[y * width + x] = 1
          break
        }
  return out
}

/** Each pixel's age over `covers`, the masks of the last images, the newest last: the images since
 *  it was last covered, 0 covered now, `NEVER` in none of them. */
export function ages(covers: readonly Uint8Array[]) {
  const newest = covers.length - 1
  const out = new Uint8Array(covers[newest]!.length).fill(NEVER)
  for (let back = Math.min(AGES, newest); back >= 0; back--) {
    const mask = covers[newest - back]!
    for (let p = 0; p < out.length; p++) if (mask[p]) out[p] = back
  }
  return out
}

/** The regions of an image at rest after a motion: the room (0), the wake — swept, left, off the
 *  mover's edges — (1), the mover where it rests and its edges (2), the swept screen's own edges
 *  (3). */
export const ROOM = 0,
  WAKE = 1,
  MOVER = 2,
  RIM = 3

/** The region of each pixel once the boxes, which swept `sweep`, rest on `rest`. */
export function restRegions(screen: Screen, sweep: Uint8Array, rest: Uint8Array) {
  const mover = grown(screen, rest),
    near = grown(screen, sweep)
  return sweep.map((swept, p) => (mover[p] ? MOVER : swept ? WAKE : near[p] ? RIM : ROOM))
}
