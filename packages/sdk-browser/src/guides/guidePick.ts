import { invertMatrix4 } from '../../../math/src/matrix/matrix4Inverse.ts'
import { rayTriangle } from '../../../math/src/geometry/rayTriangle.ts'
import { saturate } from '../../../math/src/scalar/reals.ts'
import { transformAffinePoint, transformDirectionRow } from '../../../math/src/vector/vector.ts'
import type { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import type { GuidePiece } from './guideObject.ts'
import { guideOf, guidesHeld, type GuideHandle, type Guides, type HeldEntry } from './guideSet.ts'
import {
  elementCount,
  elementGap,
  inView,
  passedBy,
  readView,
  type PickView,
} from './guidePickView.ts'

/** What a pick asks: the guides it may meet — those `only` lists, else every one —, how near the
 *  pointer, in CSS pixels, a guide none is under is still taken (`tolerance`, 0 for none), and how
 *  far along the ray at most, in its units (`far`, Infinity for no bound). */
export type GuidePickAsk = {
  only?: readonly GuideHandle[]
  tolerance: number
  far: number
}

/** What a pick met: the guide, its piece and the triangle, dot or segment of that piece
 *  (`index`), the world point of it nearest the ray — where the ray meets a face —, how far along
 *  the ray, in its units, and whether the guide is of the foreground. */
export type GuidePicked = {
  entry: HeldEntry
  piece: GuidePiece
  index: number
  point: Float64Array
  distance: number
  foreground: boolean
}

/** The guides of the layer a pick walks, while it walks them (`pickLayer`); the best met yet. */
const walked: HeldEntry[] = []
const best = {
  entry: undefined as HeldEntry | undefined,
  piece: undefined as GuidePiece | undefined,
  index: 0,
  t: 0,
}
const inverse = new Float64Array(16),
  origin = new Float64Array(3),
  through = new Float64Array(3),
  ends = new Float64Array(9)
/** The point last found nearest the ray (`segmentNear`), then its squared distance from it. */
const near = new Float64Array(4)

/** Whether `entry` is a guide of `held` the views through `camera` draw on the layer asked: shown,
 *  every view's or that camera's own (`GuideLayer.camera`). */
const drawnIn = (
  entry: HeldEntry | undefined,
  held: ReadonlySet<HeldEntry>,
  camera: object,
  foreground: boolean,
): entry is HeldEntry =>
  entry !== undefined &&
  held.has(entry) &&
  entry.visible &&
  entry.foreground === foreground &&
  (entry.group.camera === undefined || entry.group.camera === camera)

/** The guides of `held` a pick walks on one layer, into `walked`: those of `ask.only` alone, a
 *  guide of another set or removed passed by, or every one; none hidden, none of another view. */
function walk(held: ReadonlySet<HeldEntry>, ask: GuidePickAsk, camera: object, front: boolean) {
  walked.length = 0
  if (ask.only)
    for (const handle of ask.only) {
      const entry = guideOf(handle)
      if (drawnIn(entry, held, camera, front)) walked.push(entry)
    }
  else for (const entry of held) if (drawnIn(entry, held, camera, front)) walked.push(entry)
  return walked.length > 0
}

/** Element `index` of `piece` of `entry`, `t` along the ray, the best met yet. */
function keep(
  entry: HeldEntry | undefined,
  piece: GuidePiece | undefined,
  index: number,
  t: number,
) {
  best.entry = entry
  best.piece = piece
  best.index = index
  best.t = t
}

/** The ray taken into the frame `matrix` places its guide in (`origin`, `through`): its parameter
 *  is the world ray's. */
function rayInto(matrix: Float64Array, ray: Ray) {
  invertMatrix4(inverse, matrix)
  const { origin: o, direction: d } = ray
  transformAffinePoint(origin, inverse, o.x, o.y, o.z)
  for (let r = 0; r < 3; r++) through[r] = transformDirectionRow(inverse, r, d.x, d.y, d.z)
}

/** The ray parameter of the point of the segment of `ends` from corner `a` to corner `b` nearest
 *  the ray — an end where the ray passes beyond it —, the ray's direction a unit vector, as every
 *  ray through a view is (`Camera.rayThrough`): that point, and its squared distance from the
 *  ray, written into `near`. */
function segmentNear(ray: Ray, a: number, b: number) {
  const { origin: o, direction: d } = ray
  const ux = ends[b]! - ends[a]!,
    uy = ends[b + 1]! - ends[a + 1]!,
    uz = ends[b + 2]! - ends[a + 2]!
  const wx = ends[a]! - o.x,
    wy = ends[a + 1]! - o.y,
    wz = ends[a + 2]! - o.z
  const uu = ux * ux + uy * uy + uz * uz,
    ud = ux * d.x + uy * d.y + uz * d.z,
    wu = wx * ux + wy * uy + wz * uz,
    wd = wx * d.x + wy * d.y + wz * d.z
  const across = uu - ud * ud
  const s = across > 0 ? saturate((ud * wd - wu) / across) : 0
  const t = wd + s * ud
  near[0] = ends[a]! + s * ux
  near[1] = ends[a + 1]! + s * uy
  near[2] = ends[a + 2]! + s * uz
  near[3] = (near[0] - o.x - t * d.x) ** 2 + (near[1] - o.y - t * d.y) ** 2
  near[3] += (near[2] - o.z - t * d.z) ** 2
  return t
}

/** The ray parameter of the point of element `k` of `piece` nearest the ray — of its segment, its
 *  dot, or the nearest edge of its triangle —, its guide placed by `matrix`: that point in `near`. */
function elementAhead(matrix: Float64Array, piece: GuidePiece, k: number, ray: Ray) {
  const corners = piece.faces ? 3 : piece.dots ? 1 : 2,
    from = piece.ends
  for (let c = 0; c < corners; c++) {
    const at = 3 * (k * corners + c)
    transformAffinePoint(ends, matrix, from[at]!, from[at + 1]!, from[at + 2]!, 3 * c)
  }
  if (corners < 3) return segmentNear(ray, 0, 3 * (corners - 1))
  let edge = 0,
    closest = Infinity
  for (let e = 0; e < 3; e++) {
    segmentNear(ray, 3 * e, 3 * ((e + 1) % 3))
    if (!(near[3]! < closest)) continue
    edge = e
    closest = near[3]!
  }
  return segmentNear(ray, 3 * edge, 3 * ((edge + 1) % 3))
}

/** The element of the guides walked under the pointer nearest along the ray, nearer than `far`, in
 *  `best`: a triangle the ray meets, a segment or a dot within half its width (`elementGap`), each
 *  piece whose box stands farther passed by (`passedBy`). */
function under(view: PickView, slope: number, ray: Ray, far: number) {
  keep(undefined, undefined, 0, far)
  for (const entry of walked) {
    inView(entry.matrix)
    let taken = false
    for (const piece of entry.pieces) {
      if (passedBy(view, slope, piece, 0)) continue
      if (piece.faces && !taken) {
        rayInto(entry.matrix, ray)
        taken = true
      }
      const count = elementCount(piece)
      for (let k = 0; k < count; k++) {
        const t = piece.faces
          ? rayTriangle(origin, through, piece.ends, 9 * k, 0, best.t)
          : elementGap(view, slope, piece, k) <= 0
            ? elementAhead(entry.matrix, piece, k, ray)
            : Infinity
        if (t < best.t) keep(entry, piece, k, t)
      }
    }
  }
}

/** The element of the guides walked nearest the pointer within `tolerance` pixels, nearer than
 *  `far` along the ray, in `best` — of two as near, the later —, each piece whose box stands
 *  farther passed by (`passedBy`). */
function nearest(view: PickView, slope: number, ray: Ray, { tolerance, far }: GuidePickAsk) {
  let within = tolerance
  keep(undefined, undefined, 0, far)
  for (const entry of walked) {
    inView(entry.matrix)
    for (const piece of entry.pieces) {
      if (passedBy(view, slope, piece, within)) continue
      const count = elementCount(piece)
      for (let k = 0; k < count; k++) {
        const gap = elementGap(view, slope, piece, k)
        if (!(gap <= within)) continue
        const t = elementAhead(entry.matrix, piece, k, ray)
        if (!(t < far)) continue
        within = gap
        keep(entry, piece, k, t)
      }
    }
  }
}

/** What the walk met (`best`), none for nothing: on a face the ray meets, if met `under` the
 *  pointer, else at its point nearest the ray; `best` let go of it. */
function picked(ray: Ray, foreground: boolean, underPointer: boolean): GuidePicked | null {
  const { entry, piece, index, t } = best
  keep(undefined, undefined, 0, 0)
  if (!entry || !piece) return null
  const onFace = underPointer && piece.faces === true
  const { origin: o, direction: d } = ray
  if (!onFace) elementAhead(entry.matrix, piece, index, ray)
  const point = onFace
    ? Float64Array.of(o.x + t * d.x, o.y + t * d.y, o.z + t * d.z)
    : near.slice(0, 3)
  return { entry, piece, index, point, distance: t, foreground }
}

/** The guide of one layer a pick takes: under the pointer first, else within the tolerance; the
 *  guides walked let go of once read — a guide removed or a world gone is no pick's to keep. */
function pickLayer(
  held: ReadonlySet<HeldEntry>,
  ray: Ray,
  view: PickView,
  slope: number,
  ask: GuidePickAsk,
  foreground: boolean,
) {
  if (!walk(held, ask, view.camera, foreground)) return null
  under(view, slope, ray, ask.far)
  const underPointer = best.entry !== undefined
  if (!underPointer && ask.tolerance > 0) nearest(view, slope, ray, ask)
  walked.length = 0
  return picked(ray, foreground, underPointer)
}

/**
 * THE GUIDE UNDER THE POINTER, picked as it is drawn in `view` — the pointer's place in it, the ray
 * through it —, as Unreal reads its hit proxies (`FViewport::GetHitProxy`): of the guides of
 * `guides` that view draws — shown, every view's or its camera's own —, those `ask.only` lists or
 * every one, the foreground's first, which no part of the scene hides, then the scene's. On each
 * layer, the ray against the triangles of the faces, and the lines and dots as wide as they are
 * drawn, the nearest met along the ray winning; met by none, the element nearest the pointer
 * within `ask.tolerance` CSS pixels, as Unreal reads a square of hit proxies around the pointer
 * (`HitProxySize`) — a thin line taken a few pixels off, the nearest of two winning, never the
 * first met. Synchronous, on the CPU, paid when asked and never per frame: each guide where it was
 * last drawn (`GuideEntry.matrix`), its pieces in its own frame as drawn (`objectPieces`,
 * `shapePiece`), a piece whose box stands too far from the pointer passed by before its elements
 * are read (`passedBy`). A guide not drawn — hidden, removed, of another view or another world's —
 * is never met. None met: `null`.
 */
export function pickGuides(guides: Guides, ray: Ray, view: PickView, ask: GuidePickAsk) {
  const held = guidesHeld(guides)
  if (!held?.size) return null
  const slope = readView(view)
  return (
    pickLayer(held, ray, view, slope, ask, true) ?? pickLayer(held, ray, view, slope, ask, false)
  )
}
