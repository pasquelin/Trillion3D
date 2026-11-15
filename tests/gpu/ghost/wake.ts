// Where a chart's motion moved its image (#1598), known exactly from the motion: the pixels its boxes
// (`Dressed.boxes`) cover at a pose — each box's corners projected through the camera of that pose,
// their convex hull filled —, how many images ago a pixel was last covered, and the regions a
// ghost proof reads: the wake (swept and left), the mover where it is, the rest of the room. Masks
// are in the capture's order, the bottom row first, a byte a pixel.
import type { ChartBox, ChartPose, Vec3 } from '../../../bench/kit/charts/chart.ts'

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

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const unit = (a: Vec3): Vec3 => {
  const length = Math.hypot(a[0], a[1], a[2])
  return [a[0] / length, a[1] / length, a[2] / length]
}

/** The screen point of a world point seen by a camera at `pose` looking at its target, the
 *  world's up its up: column and row from the bottom left, in pixels; none at or behind its eye. */
function projector({ width, height, fov }: Screen, { eye, target }: ChartPose) {
  const forward = unit(sub(target, eye)),
    right = unit(cross(forward, [0, 1, 0])),
    up = cross(right, forward)
  const slope = Math.tan((fov * Math.PI) / 360),
    aspect = width / height
  return (point: Vec3): [number, number] | null => {
    const d = sub(point, eye),
      depth = dot(d, forward)
    if (depth <= 1e-3) return null
    return [
      ((dot(d, right) / (depth * slope * aspect) + 1) / 2) * width,
      ((dot(d, up) / (depth * slope) + 1) / 2) * height,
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
  Math.max(0, Math.floor(Math.min(...values))),
  Math.min(size - 1, Math.ceil(Math.max(...values))),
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
        if (mask[y * width + Math.min(width - 1, Math.max(0, x + d))]) {
          across[y * width + x] = 1
          break
        }
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let d = -reach; d <= reach; d++)
        if (across[Math.min(height - 1, Math.max(0, y + d)) * width + x]) {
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
