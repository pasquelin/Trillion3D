import { clamp } from '../../../../math/src/scalar/reals.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'

/**
 * THE CONTINUOUS LEVEL OF DETAIL OF A VOLUME (`CalcLOD`): how many times coarser than its own resolution a
 * volume may be sampled from where the view sees it. The level is the log of the volume's smallest side in voxels over the pixels its bounds cover,
 * held between 0 and the coarsest level (the log of that side), and 2 to the level plus the bias is the factor the lighting cache, the occlusion, the
 * baked grid and the march's steps are made coarser by. A volume outside the view's frustum takes the coarsest level.
 */

/** What the level reads of the view. */
export interface LodView {
  readonly eye: ArrayLike<number>
  /** The view-projection matrix, column-major, from which the frustum's sides are taken. */
  readonly viewProjection: ArrayLike<number>
  /** The tangent of half the horizontal field of view; half the width the view covers, in world units, for an orthographic one (`orthographic`). */
  readonly tanHalfFov: number
  /** Whether the view is orthographic: a pixel is as wide at any distance, `tanHalfFov` over half the view's width in pixels. */
  readonly orthographic?: boolean
  /** The view's width in pixels, and the factor the volumes' image is downsampled by. */
  readonly viewWidth: number
  readonly downsample: number
  readonly near: number
}

/** A volume's world bounds: the box (its centre and half extents) and the radius of its sphere. */
export interface LodBounds {
  readonly origin: readonly [number, number, number]
  readonly extent: readonly [number, number, number]
  readonly radius: number
}

/** World bounds a frame holds and writes again (`worldBoundsOf`'s `out`). */
export interface HeldBounds {
  readonly origin: [number, number, number]
  readonly extent: [number, number, number]
  radius: number
}

/** World bounds of nothing, to be written (`worldBoundsOf`). */
export const newBounds = (): HeldBounds => ({ origin: [0, 0, 0], extent: [0, 0, 0], radius: 0 })

/** The level and the bias a volume is given. */
export interface LodValue {
  readonly lod: number
  readonly bias: number
}

/** The level of detail of a volume of no detail: the volume's own resolution. */
export const NO_LOD: LodValue = { lod: 0, bias: 0 }

/** The factor a level and a bias make the volume coarser by (`CalcLODFactor`, `:877`). */
export const lodFactor = (value: LodValue) => 2 ** (value.lod + value.bias)

/** The factor for the level alone, the bias left out (the lighting cache's and the occlusion's resolution, `:892`). */
export const lodFactorOfLevel = (value: LodValue) => 2 ** value.lod

/** The world bounds of a box (centre and half extents in the volume's local space) carried by `toWorld`, column-major, written into
 *  `out`, which a frame holds, making nothing. */
export function worldBoundsOf(
  toWorld: ArrayLike<number>,
  centre: readonly number[],
  extent: readonly number[],
  out: HeldBounds = newBounds(),
): LodBounds {
  let scale = 0
  for (let r = 0; r < 3; r++) {
    out.origin[r] =
      toWorld[r] * centre[0] +
      toWorld[4 + r] * centre[1] +
      toWorld[8 + r] * centre[2] +
      toWorld[12 + r]
    out.extent[r] =
      Math.abs(toWorld[r]) * extent[0] +
      Math.abs(toWorld[4 + r]) * extent[1] +
      Math.abs(toWorld[8 + r]) * extent[2]
    const c = 4 * r
    scale = Math.max(scale, toWorld[c] ** 2 + toWorld[c + 1] ** 2 + toWorld[c + 2] ** 2)
  }
  // The radius by the engine's length rule (`length3`), which the optimiser inlines: `hypot3`, left
  // a call, boxed its root at each volume of each image.
  out.radius = length3(extent[0], extent[1], extent[2]) * Math.sqrt(scale)
  return out
}

/** Whether the box is on the inner side of the frustum's plane `w ± axis` of the view-projection matrix `m`: `axis` its row (0 or 1),
 *  `sign` +1 or -1. */
function insidePlane(m: ArrayLike<number>, bounds: LodBounds, axis: number, sign: number) {
  const p0 = m[3] + sign * m[axis],
    p1 = m[7] + sign * m[4 + axis],
    p2 = m[11] + sign * m[8 + axis],
    p3 = m[15] + sign * m[12 + axis]
  const reach =
    Math.abs(p0) * bounds.extent[0] +
    Math.abs(p1) * bounds.extent[1] +
    Math.abs(p2) * bounds.extent[2]
  return p0 * bounds.origin[0] + p1 * bounds.origin[1] + p2 * bounds.origin[2] + p3 + reach >= 0
}

/** Whether the box meets the view's frustum: against the four sides taken from the view-projection matrix (the depth planes are left out: the far plane is
 *  at infinity and the volume is drawn from the near one). */
const inFrustum = (m: ArrayLike<number>, bounds: LodBounds) =>
  insidePlane(m, bounds, 0, 1) &&
  insidePlane(m, bounds, 0, -1) &&
  insidePlane(m, bounds, 1, 1) &&
  insidePlane(m, bounds, 1, -1)

/**
 * The level of detail of a volume seen by `view`: none (`NO_LOD`) where the continuous level of detail is off; else the level the pixels its
 * bounds cover give, and the bias, the volume's streaming bias and `bias` held below the coarsest level. Written into `out`, which a frame
 * holds, making nothing.
 */
export function calcLod(
  c: {
    view: LodView
    bounds: LodBounds
    /** The smallest side of the volume, in voxels. */
    voxelsMin: number
    /** The volume's mip bias (`streamingMipBias`) and the setting's bias. */
    mipBias: number
    bias: number
    enabled: boolean
  },
  out: { lod: number; bias: number } = { lod: 0, bias: 0 },
): LodValue {
  if (!c.enabled) {
    out.lod = NO_LOD.lod
    out.bias = NO_LOD.bias
    return out
  }
  const { view, bounds } = c
  const maxLod = Math.floor(Math.log2(c.voxelsMin))
  let lod = maxLod
  if (inFrustum(view.viewProjection, bounds)) {
    // The pixel width at the nearest distance of the volume's bounds, and the pixels its widest side covers. The distance by the
    // engine's length rule (`length3`), whose small readers the optimiser inlines: `hypot3`, left a call, boxed its three
    // differences and its root at each volume of each image.
    const pixelWidth = view.tanHalfFov / ((view.viewWidth * 0.5) / view.downsample)
    const distance = view.orthographic
      ? 1
      : Math.max(
          length3(
            bounds.origin[0] - view.eye[0],
            bounds.origin[1] - view.eye[1],
            bounds.origin[2] - view.eye[2],
          ) - bounds.radius,
          view.near,
        )
    const widest = Math.max(bounds.extent[0], bounds.extent[1], bounds.extent[2])
    const coverage = (2 * widest) / (distance * pixelWidth)
    lod = clamp(Math.log2(c.voxelsMin / coverage), 0, maxLod)
  }
  out.lod = lod
  out.bias = Math.min(c.mipBias + c.bias, maxLod - lod)
  return out
}
