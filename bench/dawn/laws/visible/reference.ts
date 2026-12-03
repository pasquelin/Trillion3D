// The visible law's reference and judge (#1618). The reference is brute force, on the CPU: every
// object of the scene drawn, each triangle of its box, with no culling, no assembly, no level of
// detail and no proxy — a depth buffer and the object's identifier per pixel, at the pose the engine
// drew. The judge reads the engine's image as its object-ID view (`idOf`) and counts each object's
// pixels in both: an object the reference shows on `LEAST_PIXELS` pixels or more and the engine on
// none is missing. Pure.
import type { SceneBox, Vec3 } from './scene.ts'
import { idOf, type Transfer } from './palette.ts'
import { length3 } from '../../../../packages/math/src/vector/vector.ts'
import { perspectiveSlope } from '../../../../packages/math/src/projection/camera.ts'

/** The pixels an object must cover in the reference for its absence to fail the law: below it, a
 *  sliver the two rasters may round apart. */
export const LEAST_PIXELS = 16

/** A view as the reference draws it: the eye, the point it looks at, the vertical field in degrees,
 *  the near plane, and the image's size. */
export type RefView = {
  eye: Vec3
  look: Vec3
  fov: number
  near: number
  width: number
  height: number
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const unit = (a: Vec3): Vec3 => {
  const n = length3(a[0], a[1], a[2])
  return [a[0] / n, a[1] / n, a[2] / n]
}

/** The eight corners of a box, and its twelve triangles by corner. */
const CORNER = (k: number, { min, max }: SceneBox): Vec3 => [
  k & 1 ? max[0] : min[0],
  k & 2 ? max[1] : min[1],
  k & 4 ? max[2] : min[2],
]
const TRIANGLES = [
  [0, 1, 3],
  [0, 3, 2],
  [4, 6, 7],
  [4, 7, 5],
  [0, 4, 5],
  [0, 5, 1],
  [2, 3, 7],
  [2, 7, 6],
  [0, 2, 6],
  [0, 6, 4],
  [1, 5, 7],
  [1, 7, 3],
]

/** A polygon of view-space points (x right, y up, z forward) cut by the near plane: what lies past it. */
function clipNear(points: Vec3[], near: number) {
  const out: Vec3[] = []
  points.forEach((a, k) => {
    const b = points[(k + 1) % points.length]
    if (a[2] >= near) out.push(a)
    if (a[2] >= near !== b[2] >= near) {
      const t = (near - a[2]) / (b[2] - a[2])
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), near])
    }
  })
  return out
}

/** The identifier of the nearest object at each pixel of `view`, top row first, 0 for none: every
 *  box of `boxes` drawn whole. */
export function referenceIds(boxes: readonly SceneBox[], view: RefView) {
  const { width, height, near } = view
  const forward = unit(sub(view.look, view.eye))
  const right = unit(cross(forward, [0, 1, 0]))
  const up = cross(right, forward)
  // The engine's own slope of a vertical field (`perspectiveSlope`): one picture for both.
  const tan = perspectiveSlope(view.fov),
    aspect = width / height
  const ids = new Uint16Array(width * height)
  const depth = new Float32Array(width * height) // 1 / distance: the larger, the nearer
  const toScreen = ([x, y, z]: Vec3): Vec3 => [
    (x / (z * tan * aspect) / 2 + 0.5) * width,
    (0.5 - y / (z * tan) / 2) * height,
    1 / z,
  ]
  for (const box of boxes) {
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
      const d = sub(CORNER(k, box), view.eye)
      return [dot(d, right), dot(d, up), dot(d, forward)] as Vec3
    })
    for (const triangle of TRIANGLES) {
      const polygon = clipNear(
        triangle.map((k) => corners[k]),
        near,
      ).map(toScreen)
      for (let k = 1; k + 1 < polygon.length; k++)
        fill(ids, depth, width, height, box.id, polygon[0], polygon[k], polygon[k + 1])
    }
  }
  return ids
}

/** Triangle `a b c` in screen space (x, y, 1/z) filled where it is nearer, pixel centres inside. */
function fill(
  ids: Uint16Array,
  depth: Float32Array,
  width: number,
  height: number,
  id: number,
  a: Vec3,
  b: Vec3,
  c: Vec3,
) {
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  if (!area) return
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])))
  const x1 = Math.min(width - 1, Math.ceil(Math.max(a[0], b[0], c[0])))
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])))
  const y1 = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1], c[1])))
  const edge = (p: Vec3, q: Vec3, x: number, y: number) =>
    ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / area
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const [px, py] = [x + 0.5, y + 0.5]
      const wa = edge(b, c, px, py),
        wb = edge(c, a, px, py),
        wc = edge(a, b, px, py)
      if (wa < 0 || wb < 0 || wc < 0) continue
      const near = wa * a[2] + wb * b[2] + wc * c[2]
      const at = y * width + x
      if (near <= depth[at]) continue
      depth[at] = near
      ids[at] = id
    }
}

/** Each identifier's pixels in an image of identifiers. */
export function pixelsOf(ids: ArrayLike<number>) {
  const counts = new Map<number, number>()
  for (let k = 0; k < ids.length; k++) if (ids[k]) counts.set(ids[k], (counts.get(ids[k]) ?? 0) + 1)
  return counts
}

/** The engine's image (RGBA rows, top first) read as its object-ID view through `transfer`. */
export function engineIds(rgba: Uint8Array, width: number, height: number, transfer: Transfer) {
  const ids = new Uint16Array(width * height)
  for (let k = 0; k < ids.length; k++)
    ids[k] = idOf(rgba[k * 4], rgba[k * 4 + 1], rgba[k * 4 + 2], transfer)
  return ids
}

/** The objects the reference `reference` shows on `LEAST_PIXELS` or more that the engine's `drawn`
 *  shows on none, with their pixels in the reference; and the share of the reference's covered
 *  pixels whose engine pixel names the same object — how well the two images agree, the read of
 *  the ID view checked by it. */
export function judgeImages(reference: Uint16Array, drawn: Uint16Array) {
  const want = pixelsOf(reference),
    got = pixelsOf(drawn)
  const missing = [...want]
    .filter(([id, pixels]) => pixels >= LEAST_PIXELS && !got.get(id))
    .map(([id, pixels]) => ({ id, pixels }))
  let covered = 0,
    same = 0
  for (let k = 0; k < reference.length; k++)
    if (reference[k]) {
      covered++
      if (drawn[k] === reference[k]) same++
    }
  return { missing, agreement: covered ? same / covered : 1 }
}
