import { saturate } from '../scalar/reals.ts'
import { length2 } from '../vector/vector.ts'

/** The distance from the point `(px, py)` to the segment from `(ax, ay)` to `(bx, by)`, in the
 *  plane: to its nearest point, an end where the point lies past it. */
export function segmentDistance2(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
) {
  const dx = bx - ax,
    dy = by - ay
  const length = dx * dx + dy * dy
  const t = length > 0 ? saturate(((px - ax) * dx + (py - ay) * dy) / length) : 0
  return length2(px - ax - t * dx, py - ay - t * dy)
}

/** The distance from the point `(px, py)` to the triangle of corners `v[at…at + 5]` (three pairs),
 *  in the plane: 0 inside it or on an edge, whichever its winding, else to its nearest edge. */
export function triangleDistance2(px: number, py: number, v: ArrayLike<number>, at = 0) {
  const ax = v[at]!,
    ay = v[at + 1]!,
    bx = v[at + 2]!,
    by = v[at + 3]!,
    cx = v[at + 4]!,
    cy = v[at + 5]!
  const ab = (bx - ax) * (py - ay) - (by - ay) * (px - ax),
    bc = (cx - bx) * (py - by) - (cy - by) * (px - bx),
    ca = (ax - cx) * (py - cy) - (ay - cy) * (px - cx)
  if ((ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0)) return 0
  return Math.min(
    segmentDistance2(px, py, ax, ay, bx, by),
    segmentDistance2(px, py, bx, by, cx, cy),
    segmentDistance2(px, py, cx, cy, ax, ay),
  )
}
