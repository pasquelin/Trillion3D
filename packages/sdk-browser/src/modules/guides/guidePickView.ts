import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import {
  segmentDistance2,
  triangleDistance2,
} from '../../../../math/src/geometry/planarDistance.ts'
import {
  drawnView,
  drawnZoom,
  perspectiveNear,
  perspectiveSlope,
} from '../../../../math/src/projection/camera.ts'
import { length2, transformAffinePoint } from '../../../../math/src/vector/vector.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { readCameraWorld } from '../../camera/world.ts'
import { createEngineCamera } from '../../camera/engineCamera.ts'
import { viewAspect, type CanvasPoint } from '../../session/world/raycast.ts'
import type { ViewRect } from '../../session/world/views.ts'
import type { GuidePiece } from './guideObject.ts'

/** The view a pointer is read in — its camera, its shape, its size in CSS pixels — and the
 *  pointer's place in it, CSS pixels from its top left: what a distance in pixels is read by
 *  (`./guidePick.ts`). The caller's own record, rewritten at each pick (`readPickView`). */
export type PickView = {
  camera: Camera
  aspect: number
  width: number
  height: number
  x: number
  y: number
}

/** Writes into `view` the view of `camera` a pointer at `point` of `canvas` is read in: the
 *  picture the camera draws over `picture`, a rectangle of the canvas (`drawnRect`), or over the
 *  whole canvas, at the shape it is drawn at (`viewAspect`), the point taken into it. */
export function readPickView(
  view: PickView,
  camera: Camera,
  canvas: HTMLCanvasElement,
  picture: ViewRect | undefined,
  point: CanvasPoint,
) {
  view.camera = camera
  view.aspect = viewAspect(canvas, picture)
  view.width = picture ? picture.width : canvas.clientWidth
  view.height = picture ? picture.height : canvas.clientHeight
  view.x = point.x - (picture?.x ?? 0)
  view.y = point.y - (picture?.y ?? 0)
  return view
}

/** How much farther than its drawn reach a piece's box may stand and still be walked, in pixels:
 *  the rounding of one projection against another, never a pixel's worth. */
const BOX_SLACK = 1e-6

/** The camera of the view read last (`readView`), read through the pose's contract
 *  (`readCameraWorld`): its world pose resolved, ancestors included, and its view, that pose's
 *  inverse. */
const picked = createEngineCamera()
const seen = new Float64Array(4),
  toView = new Float64Array(16)
/** The points last taken into the view (`inView`), three numbers each: a corner, or the two ends
 *  of a segment. */
const placed = new Float64Array(6)
/** Where the corners last projected land (`landedAt`), CSS pixels: two numbers a corner. */
const flat = new Float64Array(6)
/** How far ahead of the eye the view read last draws from (`readView`): a perspective camera's
 *  near plane (`perspectiveNear`), none for an orthographic one. */
let nearPlane = -Infinity
/** The box of each piece in its guide's frame, low corner then high: made at its first pick and
 *  kept on it — a rewrite makes a new piece. */
const boxes = new WeakMap<GuidePiece, Float64Array>()

/** The view's projection, read once a pick: the camera's view matrix (`picked`), its near plane,
 *  and its slope — or, 0 for an orthographic camera, its box (`seen`) — at the zoom it is drawn at
 *  (`drawnZoom`). */
export function readView(view: PickView) {
  const { camera, aspect } = view
  readCameraWorld(picked, camera, aspect)
  const zoom = drawnZoom(camera)
  if (camera.projection === 'orthographic') drawnView(camera, aspect, zoom, seen)
  const perspective = camera.projection === 'perspective'
  nearPlane = perspective ? perspectiveNear(camera.near) : -Infinity
  return perspective ? perspectiveSlope(camera.fov, zoom) : 0
}

/** A guide placed by `matrix` taken into the view read last (`readView`): what `landedAt` reads. */
export const inView = (matrix: Float64Array) => void multiplyMatrix4(toView, picked.view, matrix)

/** Where the view point `placed[from…]` lands in the view, CSS pixels, written into `flat` at
 *  `at`; false for a point behind the eye. `slope` is a perspective camera's (`readView`), 0 an
 *  orthographic one's. */
function projected(view: PickView, slope: number, from: number, at: number) {
  const x = placed[from]!,
    y = placed[from + 1]!
  let sx: number, sy: number
  if (slope > 0) {
    const ahead = -placed[from + 2]!
    if (!(ahead > 0)) return false
    sx = x / (ahead * slope * view.aspect)
    sy = y / (ahead * slope)
  } else {
    sx = (x - seen[0]!) / seen[2]!
    sy = (y - seen[1]!) / seen[3]!
  }
  flat[at] = ((sx + 1) / 2) * view.width
  flat[at + 1] = ((1 - sy) / 2) * view.height
  return true
}

/** Where the point `(x, y, z)` of the guide taken into the view (`inView`) lands in it, CSS pixels,
 *  written into `flat` at `at` (`projected`); false for a point behind the eye. */
function landedAt(view: PickView, slope: number, x: number, y: number, z: number, at: number) {
  transformAffinePoint(placed, toView, x, y, z)
  return projected(view, slope, 0, at)
}

/** Moves the end of `placed` at `from` toward the one at `to`, by `share` of the way. */
function slide(from: number, to: number, share: number) {
  for (let c = 0; c < 3; c++)
    placed[from + c] = placed[from + c]! + (placed[to + c]! - placed[from + c]!) * share
}

/** Where segment or dot `k` of `piece`, its guide taken into the view (`inView`), lands as the
 *  guide pass draws it, written into `flat`: an end nearer than the near plane slid onto it along
 *  the segment, as `lineClip` slides it (`./guideCorner.ts`); false where both ends lie nearer — a
 *  dot nearer —, which draws nothing. */
function segmentLanded(view: PickView, slope: number, piece: GuidePiece, k: number) {
  const { ends, dots } = piece
  const a = k * (dots ? 3 : 6),
    b = dots ? a : a + 3
  transformAffinePoint(placed, toView, ends[a]!, ends[a + 1]!, ends[a + 2]!, 0)
  transformAffinePoint(placed, toView, ends[b]!, ends[b + 1]!, ends[b + 2]!, 3)
  // How far past the near plane each end lies: a negative one is nearer than it.
  const pastA = -placed[2]! - nearPlane,
    pastB = -placed[5]! - nearPlane
  if (!(pastA >= 0 || pastB >= 0)) return false
  if (pastA < 0) slide(0, 3, pastA / (pastA - pastB))
  else if (pastB < 0) slide(3, 0, pastB / (pastB - pastA))
  return projected(view, slope, 0, 0) && projected(view, slope, 3, 2)
}

/** The box of `piece` in its guide's frame (`boxes`). */
function boxOf(piece: GuidePiece) {
  let box = boxes.get(piece)
  if (box) return box
  box = Float64Array.of(Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity)
  const { ends } = piece
  for (let k = 0; k < ends.length; k++) {
    box[k % 3] = Math.min(box[k % 3]!, ends[k]!)
    box[3 + (k % 3)] = Math.max(box[3 + (k % 3)]!, ends[k]!)
  }
  boxes.set(piece, box)
  return box
}

/** How many triangles, dots or segments `piece` holds. */
export const elementCount = (piece: GuidePiece) =>
  piece.ends.length / (piece.faces ? 9 : piece.dots ? 3 : 6)

/** Whether no part of `piece` drawn stands within `reach` pixels of the pointer, its guide taken
 *  into the view (`inView`): the pointer farther from the rectangle of its box's corners than
 *  `reach` and half its width — a box wholly ahead of the eye lands inside that rectangle —; a
 *  piece reaching behind the eye is never passed by, an empty one always. */
export function passedBy(view: PickView, slope: number, piece: GuidePiece, reach: number) {
  const box = boxOf(piece)
  if (!(box[0]! <= box[3]!)) return true
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity
  for (let k = 0; k < 8; k++) {
    if (!landedAt(view, slope, box[k & 1 ? 3 : 0]!, box[k & 2 ? 4 : 1]!, box[k & 4 ? 5 : 2]!, 0))
      return false
    left = Math.min(left, flat[0]!)
    right = Math.max(right, flat[0]!)
    top = Math.min(top, flat[1]!)
    bottom = Math.max(bottom, flat[1]!)
  }
  const across = Math.max(left - view.x, 0, view.x - right),
    down = Math.max(top - view.y, 0, view.y - bottom)
  return length2(across, down) > reach + (piece.faces ? 0 : piece.width / 2) + BOX_SLACK
}

/** How far the pointer stands from element `k` of `piece` as it is drawn, in pixels, its guide
 *  taken into the view (`inView`): from a triangle — 0 inside it —, Infinity for one a corner of
 *  which lies behind the eye; or from a segment or a dot less half its width, a segment through
 *  the near plane read from that plane on, one wholly nearer — a dot nearer — Infinity, as the
 *  guide pass draws them (`segmentLanded`). */
export function elementGap(view: PickView, slope: number, piece: GuidePiece, k: number) {
  if (!piece.faces)
    return segmentLanded(view, slope, piece, k)
      ? segmentDistance2(view.x, view.y, flat[0]!, flat[1]!, flat[2]!, flat[3]!) - piece.width / 2
      : Infinity
  const { ends } = piece
  for (let c = 0; c < 3; c++) {
    const at = 9 * k + 3 * c
    if (!landedAt(view, slope, ends[at]!, ends[at + 1]!, ends[at + 2]!, 2 * c)) return Infinity
  }
  return triangleDistance2(view.x, view.y, flat)
}
