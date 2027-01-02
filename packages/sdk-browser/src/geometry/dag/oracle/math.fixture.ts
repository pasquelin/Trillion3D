import { copyMatrix4, multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { largestAxisScale, transformPointRow } from '../../../../../math/src/vector/vector.ts'
import { OPEN_PLANES, openMark } from '../../cut/openRoot.fixture.ts'
import type { PackedDag } from '../types.ts'
import type { SelectionUniforms } from '../../../gpu/core/selection.ts'

/**
 * The CPU mirror of the kernel's planes taken into a placement's local space (`m`, 4x4
 * column-major): each plane `p` becomes `p · m`, so a local point `q` yields `p · (m q)` and a local
 * box is tested untransformed.
 */
export function frustumPlanesToLocal(
  out: Float64Array,
  planes: ArrayLike<number>,
  m: ArrayLike<number>,
) {
  for (let i = 0; i < 6; i++) {
    const a = planes[i * 4],
      b = planes[i * 4 + 1],
      c = planes[i * 4 + 2],
      d = planes[i * 4 + 3]
    out[i * 4] = m[0] * a + m[1] * b + m[2] * c + m[3] * d
    out[i * 4 + 1] = m[4] * a + m[5] * b + m[6] * c + m[7] * d
    out[i * 4 + 2] = m[8] * a + m[9] * b + m[10] * c + m[11] * d
    out[i * 4 + 3] = m[12] * a + m[13] * b + m[14] * c + m[15] * d
  }
}

/** Column-major 4×4 buffers rewritten per world, never reallocated. */
export const dagScratch = {
  view: new Float64Array(16),
  world: new Float64Array(16),
  min: [0, 0, 0] as number[],
  max: [0, 0, 0] as number[],
}

/**
 * CPU mirror of `edgeScalesAt` (`../shader/error.ts`), in doubles, same guards and order: the
 * smallest and the largest projected edge scale of the sphere of view-space centre (`x`, `y`, `z`)
 * and radius `r`, the eye at zero looking down `-z`, the near plane `near` taking the points past
 * it; zeros for a sphere wholly behind it, ones for an orthographic view.
 */
export function edgeScalesAt(
  x: number,
  y: number,
  z: number,
  r: number,
  near: number,
  perspective: boolean,
): [number, number] {
  if (!perspective) return [1, 1]
  const distSq = x * x + y * y + z * z,
    depth = -z
  const axisSq = distSq - depth * depth,
    axis = Math.sqrt(Math.max(0, axisSq))
  const tangentSq = distSq - r * r,
    tangent = Math.sqrt(Math.max(0, tangentSq))
  const unit = 1 / distSq
  let bottom = (r * axis + tangent * depth) * unit,
    top = (-r * axis + tangent * depth) * unit
  const h = near - depth
  if (tangentSq < 0 || bottom * tangent < near) {
    const across = Math.max(axis - Math.sqrt(r * r - h * h), 0)
    bottom = near / Math.sqrt(across * across + near * near)
  }
  if (tangentSq < 0 || top * tangent < near) {
    const across = axis + Math.sqrt(r * r - h * h)
    top = near / Math.sqrt(across * across + near * near)
  }
  const reachesAxis = r * r - axisSq >= Math.max(h, 0) * Math.max(h, 0)
  const minZ = Math.max(depth - r, near),
    maxZ = Math.max(depth + r, near)
  if (depth + r > near) return [minZ * top, maxZ * (reachesAxis ? 1 : bottom)]
  return [0, 0]
}

/**
 * CPU mirror of the kernel's level of detail (`../shader/error.ts`): the screen reach, in pixels,
 * of an error on the sphere (`sx`, `sy`, `sz`, `radius`) of a placement seen through `e`
 * (`view · world`) and scaled by `scale`, its largest axis scale — `F · scale · error / s`, `s` the
 * sphere's smallest projected edge scale (`edge` 0), or its largest (`edge` 1) for a leaf's floor.
 * The kernel compares it multiplied out (`errorShows`, `floorPrunes`), so an error shows exactly
 * when its reach is at the threshold or past it. A zero error reaches nothing; a negative one — a
 * parent none names — reaches past every threshold. `focal` is the view's pixels per unit at unit
 * depth on its vertical axis (`viewPixels`).
 */
export function projectedError(
  error: number,
  sx: number,
  sy: number,
  sz: number,
  radius: number,
  e: ArrayLike<number>,
  scale: number,
  focal: number,
  near: number,
  perspective = 1,
  edge: 0 | 1 = 0,
) {
  if (error === 0) return 0
  if (!(error > 0)) return Infinity
  const at = (row: number) => transformPointRow(e, row, sx, sy, sz)
  const s = edgeScalesAt(at(0), at(1), at(2), radius * scale, near, perspective > 0)[edge]
  return (focal * scale * error) / s
}

/** Whether a reach of `pixels` (`projectedError`) shows at `threshold`, as the kernel's `errorShows`
 *  decides: a zero error never shows, any other once its reach is at the threshold or past it — a
 *  parent none names, whose reach is infinite, always. */
export const reachShows = (pixels: number, threshold: number) => pixels > 0 && pixels >= threshold

/** The cut rule as the kernel's `clusterRule` takes it (`../shader/error.ts`): a resident cluster
 *  whose parent's error shows, and whose own does not or whose children are not all resident. */
export const kernelRule = (
  resident: boolean,
  parentPixels: number,
  ownPixels: number,
  childResident: boolean,
  threshold: number,
) =>
  resident &&
  reachShows(parentPixels, threshold) &&
  (!reachShows(ownPixels, threshold) || !childResident)

/**
 * What a frame sets per primitive before any descent: trunk planes brought into the
 * primitive's space, the view·world matrix, and the placement's largest axis scale. Two CPU descents
 * asked for it word for word — the oracle (`oracle.fixture.ts`) and frontier counting
 * (`../cut/cutFrontier.fixture.ts`) — ; it is written only here, so neither can drift
 * from the kernel without the other doing so too.
 */
export type DagViewFrames = {
  planes: Float64Array[]
  views: readonly ArrayLike<number>[]
  /** Each placement's largest axis scale (`largestAxisScale`, the kernel's `maxAxisScale`). */
  scales: number[]
  /** The view's pixels per unit at unit depth on its vertical axis (`viewPixels`). */
  focal: number
  near: number
  /** The projection's clip-w weight. */
  perspective: number
  pixelError: number
  /** The frustum's render-frame planes and the eye they are taken from: what the placement tree's
   *  world boxes are tested against (`../shader/placementTreeWgsl.ts`). */
  viewPlanes: Float64Array
  cameraWorld: readonly number[]
}
/** What the oracle reads of a packing. */
type OraclePack = Pick<PackedDag, 'worlds' | 'worldCount'> & Partial<PackedDag>

/** Every placement's planes and view·world, in one block each, a view of it per placement: one
 *  allocation, however many placements its table holds. */
export type DagFrameRoom = { planes: Float64Array[]; views: Float64Array[] }
export function dagFrameRoom(count: number): DagFrameRoom {
  const planeBlock = new Float64Array(count * 24),
    viewBlock = new Float64Array(count * 16)
  return {
    planes: Array.from({ length: count }, (_, w) => planeBlock.subarray(w * 24, w * 24 + 24)),
    views: Array.from({ length: count }, (_, w) => viewBlock.subarray(w * 16, w * 16 + 16)),
  }
}

/** The frames of `packed`'s placements, in a room of their own, or in `room`, made for as many
 *  placements and written whole: a caller that hands the same one again reads the last frames
 *  only. */
export function dagViewFrames(
  packed: OraclePack,
  uniforms: SelectionUniforms,
  room = dagFrameRoom(packed.worldCount),
): DagViewFrames {
  const perspective = uniforms.perspective ?? 1,
    count = packed.worldCount
  const { planes, views } = room,
    scales: number[] = []
  const { view, world } = dagScratch
  copyMatrix4(view, uniforms.view)
  for (let w = 0; w < count; w++) {
    copyMatrix4(world, packed.worlds, 0, w * 16)
    const object = planes[w]
    frustumPlanesToLocal(object, uniforms.planes, world)
    if (openMark(packed.mark?.[w])) object.set(OPEN_PLANES)
    multiplyMatrix4(views[w], view, world)
    scales.push(largestAxisScale(world))
  }
  return {
    planes,
    views,
    scales,
    focal: uniforms.pixelScale[1],
    near: uniforms.near,
    perspective,
    pixelError: uniforms.pixelError,
    viewPlanes: Float64Array.from(uniforms.planes),
    cameraWorld: uniforms.cameraWorld ?? [0, 0, 0],
  }
}
