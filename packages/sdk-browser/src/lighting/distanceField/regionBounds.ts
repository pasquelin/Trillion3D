import { clamp, clampLowWins } from '../../../../math/src/scalar/reals.ts'
import {
  clipmapExtent,
  clipmapResolution,
  GLOBAL_DISTANCE_FIELD_INFLUENCE_RANGE_IN_VOXELS as INFLUENCE_VOXELS,
  GLOBAL_DISTANCE_FIELD_MIP_PROPAGATION_STEPS as MIP_STEPS,
  GLOBAL_DISTANCE_FIELD_PAGE_RESOLUTION as PAGE,
} from '../../../../sdk-core/src/lighting/globalDistanceField.ts'
import type { GlobalDistanceFieldSettings } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'

/**
 * THE BOXES OF THE CLIPMAPS' UPDATES (`updateRegions.ts`), in centimetres: where a clipmap stands
 * for a camera, the slab it uncovers as the camera steps, the regions a placement changed that reach
 * it, and the part of its coarse mip a composite of them can change (`mipBoxOf`). A box is its centre
 * and its half-extent on each axis, or six numbers, `min` then `max`. A list of changed regions is
 * held to a bound (`holdBox`): past it, its last box grows to hold the rest.
 */

export type Vec3 = [number, number, number]

/** The regions reaching a clipmap that it composites partially: at this many it is composited
 *  whole (Unreal: `NumCulledPrimitiveModifiedBounds < 1024`, `GlobalDistanceField.cpp`), and a
 *  clipmap holds no more between its updates. */
export const MAX_PARTIAL_REGIONS = 1024

/** A region to composite again: its box, and whether the field's influence range grows it. */
export interface UpdateBound {
  readonly center: Vec3
  readonly extent: Vec3
  readonly expand: boolean
}

/** The squared distance between the box of six numbers at `at` of `a` and the box `b`: zero where they touch. */
function squaredBoxDistance(a: ArrayLike<number>, at: number, b: ArrayLike<number>) {
  let sum = 0
  for (let k = 0; k < 3; k++) {
    const low = a[at + k],
      high = a[at + 3 + k]
    const apart = Math.abs(low + high - b[k] - b[3 + k]) / 2 - (high - low + b[3 + k] - b[k]) / 2
    sum += Math.max(apart, 0) ** 2
  }
  return sum
}

/** Whether the box of six numbers at `at` of `boxes` lies within `influence` of the box `box`. */
export const reaches = (
  boxes: ArrayLike<number>,
  at: number,
  box: ArrayLike<number>,
  influence: number,
) => squaredBoxDistance(boxes, at, box) < influence * influence

/** The box of six numbers at `at` of `from` added to `list`, a flat list of boxes held to `most`:
 *  past them, the last box grows to hold it — one region for all that came after, which a partial
 *  update composites as it would each of them. */
export function holdBox(list: number[], most: number, from: ArrayLike<number>, at: number) {
  const last = list.length - 6
  if (last < (most - 1) * 6)
    return void list.push(
      from[at],
      from[at + 1],
      from[at + 2],
      from[at + 3],
      from[at + 4],
      from[at + 5],
    )
  for (let k = 0; k < 3; k++) {
    list[last + k] = Math.min(list[last + k], from[at + k])
    list[last + 3 + k] = Math.max(list[last + 3 + k], from[at + 3 + k])
  }
}

/** `list`, a flat list of boxes, left with those within `influence` of `box`, in their order. */
export function keepReaching(list: number[], box: ArrayLike<number>, influence: number) {
  let kept = 0
  for (let at = 0; at < list.length; at += 6) {
    if (!reaches(list, at, box, influence)) continue
    for (let k = 0; k < 6; k++) list[kept + k] = list[at + k]
    kept += 6
  }
  list.length = kept
}

/** The region the camera's step of `move` pages along `axis` uncovered: the slab of that many
 *  pages of the clipmap `min`, `max`, grown by half a page; none for no step. */
export function slabBound(move: Vec3, min: Vec3, max: Vec3, pageSize: number, axis: number) {
  if (move[axis] === 0) return undefined
  const lo = [...min] as Vec3
  const hi = [...max] as Vec3
  if (move[axis] > 0) lo[axis] = Math.max(max[axis] - move[axis] * pageSize, min[axis])
  else hi[axis] = Math.min(min[axis] - move[axis] * pageSize, max[axis])
  return {
    center: lo.map((l, k) => 0.5 * (l + hi[k])) as Vec3,
    extent: lo.map((l, k) => 0.5 * (hi[k] - l) + 0.5 * pageSize) as Vec3,
    expand: false,
  }
}

/** The cube of half-side `extent` about `center` as one region. */
export const wholeBound = (center: Vec3, extent: number): UpdateBound => ({
  center: [...center],
  extent: [extent, extent, extent],
  expand: false,
})

/** The regions of `boxes` (six numbers each) that lie within `influence` of `box`, as update regions
 *  that the influence range grows. */
export function reachingRegions(
  boxes: readonly number[],
  box: ArrayLike<number>,
  influence: number,
) {
  const regions: UpdateBound[] = []
  for (let at = 0; at < boxes.length; at += 6) {
    if (!reaches(boxes, at, box, influence)) continue
    const x = boxes[at],
      y = boxes[at + 1],
      z = boxes[at + 2],
      xx = boxes[at + 3],
      yy = boxes[at + 4],
      zz = boxes[at + 5]
    regions.push({
      center: [0.5 * (x + xx), 0.5 * (y + yy), 0.5 * (z + zz)],
      extent: [0.5 * (xx - x), 0.5 * (yy - y), 0.5 * (zz - z)],
      expand: true,
    })
  }
  return regions
}

/**
 * The box of the coarse mip of the clipmap at `where`, `size` voxels along (`mipWgsl.ts`), that a
 * composite of `updates` can change, in voxels of the mip: six numbers, the first voxel then the end
 * on each axis, held to the mip, an empty box where no region reaches it. A region changes the pages
 * the tile pass marks for it (`cullWgsl.ts`: a page whose box, half a voxel wider, lies within the
 * influence range of the region where it asks for it), so the mip's voxels whose centre lies in
 * them — within the region grown by that range, a page and a voxel —; each of the propagation's
 * `MIP_STEPS` steps reads a voxel's six neighbours, so the change reaches as many voxels further.
 * Past that box every voxel keeps its value: its propagation reads no page a region changed.
 */
export function mipBoxOf(updates: readonly UpdateBound[], where: Placed, size: number) {
  const mipVoxel = (2 * where.extent) / size
  const voxel = where.influence / INFLUENCE_VOXELS
  const box = [size, size, size, 0, 0, 0]
  for (const { center, extent, expand } of updates) {
    const grow = (expand ? where.influence : 0) + where.pageSize + voxel
    for (let k = 0; k < 3; k++) {
      const low = (center[k] - extent[k] - grow - where.min[k]) / mipVoxel
      const high = (center[k] + extent[k] + grow - where.min[k]) / mipVoxel
      box[k] = clamp(Math.floor(low) - MIP_STEPS, 0, box[k])
      box[3 + k] = clampLowWins(Math.ceil(high) + MIP_STEPS, box[3 + k], size)
    }
  }
  for (let k = 0; k < 3; k++) box[3 + k] = Math.max(box[3 + k], box[k])
  return box
}

/** The place of one clipmap for a camera: its centre in pages, its centre and box snapped to a page. */
export interface Placed {
  readonly pages: Vec3
  readonly snapped: Vec3
  readonly min: Vec3
  readonly max: Vec3
  readonly pageSize: number
  readonly influence: number
  readonly extent: number
}

/** The size of a page of clipmap `index`, centimetres. */
export const pageSizeOf = (settings: GlobalDistanceFieldSettings, index: number) =>
  PAGE * ((2 * clipmapExtent(settings, index)) / clipmapResolution(settings))

/** Where clipmap `index` stands when the camera is at `origin`: its centre the nearest whole page. */
export const placeAt = (settings: GlobalDistanceFieldSettings, index: number, origin: Vec3) =>
  placedAt(settings, index, origin.map((c) => Math.round(c / pageSizeOf(settings, index))) as Vec3)

/** Where clipmap `index` stands centred on the page `pages`. */
export function placedAt(
  settings: GlobalDistanceFieldSettings,
  index: number,
  pages: Vec3,
): Placed {
  const extent = clipmapExtent(settings, index)
  const voxel = (2 * extent) / clipmapResolution(settings)
  const pageSize = PAGE * voxel
  const snapped = pages.map((p) => p * pageSize) as Vec3
  return {
    pages,
    snapped,
    min: snapped.map((c) => c - extent) as Vec3,
    max: snapped.map((c) => c + extent) as Vec3,
    pageSize,
    influence: INFLUENCE_VOXELS * voxel,
    extent,
  }
}
