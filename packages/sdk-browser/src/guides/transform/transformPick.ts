import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { IDENTITY_MATRIX4, multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { rayTriangle } from '../../../../math/src/geometry/rayTriangle.ts'
import {
  segmentDistance2,
  triangleDistance2,
} from '../../../../math/src/geometry/planarDistance.ts'
import { drawnView, drawnZoom, perspectiveSlope } from '../../../../math/src/projection/camera.ts'
import {
  length2,
  length3,
  transformAffinePoint,
  transformDirectionRow,
} from '../../../../math/src/vector/vector.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { meshTriangles } from '../guideObject.ts'
import type { TransformPart } from './transformHandles.ts'
import type { TransformHandle, TransformMode } from './transformMath.ts'

/** The view the pointer is read in — its camera, its shape, its size in CSS pixels — and the
 *  pointer's place in it, CSS pixels from its top left: what a distance in pixels is read by.
 *  The control's own record, rewritten at each pick. */
export type PickView = {
  camera: Camera
  aspect: number
  width: number
  height: number
  x: number
  y: number
}

/** A part as the pick reads it, in its own frame: its triangles, or the segments of a line; and
 *  the sphere holding it, centre and radius. */
type Shape = {
  part: TransformPart
  triangles: Float64Array
  segments: Float64Array | null
  centre: readonly [number, number, number]
  radius: number
}

const inverse = new Float64Array(16),
  origin = new Float64Array(3),
  through = new Float64Array(3),
  toView = new Float64Array(16),
  viewInverse = new Float64Array(16),
  box = new Float64Array(4),
  placed = new Float64Array(3),
  flat = new Float64Array(6),
  ends = new Float64Array(6)

/** The ends of a line part's segments, two corners of three numbers each, in its own frame. */
function lineEnds(part: TransformPart) {
  const position = part.mesh.geometry.attributes.position!
  return Float64Array.from({ length: position.count * 3 }, (_, k) =>
    position.getComponent(Math.floor(k / 3), k % 3),
  )
}

/** The shape of `part` the pick reads, made once with the control. */
function shapeOf(part: TransformPart): Shape {
  const line = part.mesh.primitive === 'lineSegments'
  const triangles = line
    ? new Float64Array(0)
    : meshTriangles(part.mesh, Float64Array.from(IDENTITY_MATRIX4))
  const segments = line ? lineEnds(part) : null
  const corners = segments ?? triangles
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  for (let k = 0; k < corners.length; k++) {
    low[k % 3] = Math.min(low[k % 3]!, corners[k]!)
    high[k % 3] = Math.max(high[k % 3]!, corners[k]!)
  }
  const centre = [0, 1, 2].map((c) => (low[c]! + high[c]!) / 2) as unknown as Shape['centre']
  return {
    part,
    triangles,
    segments,
    centre,
    radius: length3((high[0]! - low[0]!) / 2, (high[1]! - low[1]!) / 2, (high[2]! - low[2]!) / 2),
  }
}

/** The view's projection, read once a pick: the camera's view matrix, and its slope or box at the
 *  zoom it is drawn at (`drawnZoom`). */
function readView(view: PickView) {
  const { camera, aspect } = view
  camera.updateWorldMatrix(true, false)
  invertMatrix4(viewInverse, camera.matrixWorld.elements)
  const zoom = drawnZoom(camera)
  if (camera.projection === 'orthographic') drawnView(camera, aspect, zoom, box)
  return camera.projection === 'perspective' ? perspectiveSlope(camera.fov, zoom) : 0
}

/** Where the view point `placed` lands in the view, CSS pixels, written into `flat` at `at`; false
 *  for a point behind the eye. `slope` is a perspective camera's (`readView`), 0 an orthographic
 *  one's, whose box `box` holds. */
function landed(view: PickView, slope: number, at: number) {
  let x: number, y: number
  if (slope > 0) {
    const ahead = -placed[2]!
    if (!(ahead > 0)) return false
    x = placed[0]! / (ahead * slope * view.aspect)
    y = placed[1]! / (ahead * slope)
  } else {
    x = (placed[0]! - box[0]!) / box[2]!
    y = (placed[1]! - box[1]!) / box[3]!
  }
  flat[at] = ((x + 1) / 2) * view.width
  flat[at + 1] = ((1 - y) / 2) * view.height
  return true
}

/** The length of the column of `toView` from `at`: the scale it applies along one axis. */
const columnLength = (at: number) => length3(toView[at]!, toView[at + 1]!, toView[at + 2]!)

/** How far the pointer stands from the sphere holding `shape`, in pixels, its pose in the view
 *  (`toView`) as it stands: 0 when it covers the pointer or lies behind the eye. */
function sphereGap(shape: Shape, view: PickView, slope: number) {
  const [x, y, z] = shape.centre
  transformAffinePoint(placed, toView, x, y, z)
  const ahead = -placed[2]!
  if (!landed(view, slope, 0)) return 0
  const scale = Math.max(columnLength(0), columnLength(4), columnLength(8))
  const across = slope > 0 ? ahead * slope : box[3]!
  const radius = ((shape.radius * scale) / across) * (view.height / 2)
  return Math.max(0, length2(flat[0]! - view.x, flat[1]! - view.y) - radius)
}

/** How far the pointer stands from `shape`'s drawn parts, in pixels: from its triangles, or from
 *  its segments less half their `width`; Infinity when every one lies behind the eye. */
function shapeGap(shape: Shape, view: PickView, slope: number, width: number) {
  const corners = shape.segments ?? shape.triangles,
    step = shape.segments ? 6 : 9
  let gap = Infinity
  for (let at = 0; at + step <= corners.length; at += step) {
    let shown = true
    for (let k = 0; k < step / 3 && shown; k++) {
      transformAffinePoint(
        placed,
        toView,
        corners[at + 3 * k]!,
        corners[at + 3 * k + 1]!,
        corners[at + 3 * k + 2]!,
      )
      shown = landed(view, slope, 2 * k)
    }
    if (!shown) continue
    const d = shape.segments
      ? segmentDistance2(view.x, view.y, flat[0]!, flat[1]!, flat[2]!, flat[3]!) - width / 2
      : triangleDistance2(view.x, view.y, flat)
    gap = Math.min(gap, d)
  }
  return gap
}

/** The ray parameter of the point of `shape`'s segment nearest the ray, its pose in the world as it
 *  stands, the ray's origin and unit direction `o`, `d` in the world. */
function segmentAhead(shape: Shape, ray: Ray) {
  const m = shape.part.mesh.matrixWorld.elements,
    s = shape.segments!
  transformAffinePoint(ends, m, s[0]!, s[1]!, s[2]!, 0)
  transformAffinePoint(ends, m, s[3]!, s[4]!, s[5]!, 3)
  const { origin: o, direction: d } = ray
  const ux = ends[3]! - ends[0]!,
    uy = ends[4]! - ends[1]!,
    uz = ends[5]! - ends[2]!
  const wx = ends[0]! - o.x,
    wy = ends[1]! - o.y,
    wz = ends[2]! - o.z
  const uu = ux * ux + uy * uy + uz * uz,
    ud = ux * d.x + uy * d.y + uz * d.z,
    wu = wx * ux + wy * uy + wz * uz,
    wd = wx * d.x + wy * d.y + wz * d.z
  const across = uu - ud * ud
  const s0 = across > 0 ? saturate((ud * wd - wu) / across) : 0
  return wd + s0 * ud
}

/** The ray parameter where the ray meets `shape`'s triangles first, below `best`, its pose in the
 *  world as it stands — a part turned with the view included —, the ray taken into its frame. */
function trianglesAhead(shape: Shape, ray: Ray, best: number) {
  invertMatrix4(inverse, shape.part.mesh.matrixWorld.elements)
  const { origin: o, direction: d } = ray
  transformAffinePoint(origin, inverse, o.x, o.y, o.z)
  for (let r = 0; r < 3; r++) through[r] = transformDirectionRow(inverse, r, d.x, d.y, d.z)
  const { triangles } = shape
  for (let at = 0; at < triangles.length; at += 9)
    best = rayTriangle(origin, through, triangles, at, 0, best)
  return best
}

/**
 * THE HANDLE UNDER THE POINTER, picked on the handles alone, as Unreal's editor picks its widget
 * before the world (`HWidgetAxis`, at `HPP_UI` above `HPP_World`): the ray against the triangles of
 * the shown parts of the mode drawn, and the lines (`stemWidth`) as wide as they are drawn, the
 * nearest met winning, whatever of the world stands in front — the handles are drawn over it
 * (`Guides.add`, `foreground`). Met by none, the handle nearest the pointer within `tolerance` CSS
 * pixels of the view (`PickView`) is taken, as Unreal reads its hit proxies over a square around the
 * pointer (`FViewport::GetHitProxy`, `HitProxySize`): a thin shaft is taken a few pixels off, and
 * the nearest of two wins, never the first met. Synchronous, on the CPU: a few thousand triangles,
 * read once in each part's own frame (`meshTriangles`, as their guide draws them), each part's pose
 * read as it stands — a part turned with the view included —, a part whose sphere lies farther
 * than the tolerance passed by; nothing allocated.
 */
export function createHandlePick(
  parts: readonly TransformPart[],
  root: Object3D,
  tolerance: number,
  width: number,
) {
  const shapes = parts.map(shapeOf)
  return (ray: Ray, mode: TransformMode, view?: PickView): TransformHandle | null => {
    let best = Infinity,
      found: TransformHandle | null = null
    // Every part where it stands now: the handles fitted, the parts turned with the view.
    root.updateWorldMatrix(true, true)
    const slope = view ? readView(view) : 0
    for (const shape of shapes) {
      const { part } = shape
      if (part.mode !== mode || !part.mesh.visible) continue
      let t = Infinity
      if (!shape.segments) t = trianglesAhead(shape, ray, best)
      else if (view) {
        multiplyMatrix4(toView, viewInverse, part.mesh.matrixWorld.elements)
        if (shapeGap(shape, view, slope, width) <= 0) t = segmentAhead(shape, ray)
      }
      if (t < best) {
        best = t
        found = part.handle
      }
    }
    return (
      found ??
      (view && tolerance > 0 ? nearestWithin(shapes, mode, view, slope, tolerance, width) : null)
    )
  }
}

/** The handle of the shown parts of `mode` nearest the pointer within `tolerance` pixels, none
 *  within it: each part whose sphere stands farther passed by (`sphereGap`). */
function nearestWithin(
  shapes: readonly Shape[],
  mode: TransformMode,
  view: PickView,
  slope: number,
  tolerance: number,
  width: number,
) {
  let nearest = tolerance,
    found: TransformHandle | null = null
  for (const shape of shapes) {
    const { part } = shape
    if (part.mode !== mode || !part.mesh.visible) continue
    multiplyMatrix4(toView, viewInverse, part.mesh.matrixWorld.elements)
    if (sphereGap(shape, view, slope) > nearest + width) continue
    const gap = shapeGap(shape, view, slope, width)
    if (gap <= nearest) {
      nearest = gap
      found = part.handle
    }
  }
  return found
}
