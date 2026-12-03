import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../contracts/distanceFieldAbi.ts'
import type { AtlasRect } from './captures.ts'
import type { Imprint } from './imprintTypes.ts'

/**
 * THE VIEW AN IMPRINT'S PAGE IS CAPTURED FROM: an orthographic view along the imprint's depth axis, from
 * outside the mesh, whose picture is the part of the imprint the page covers. The view sees the box of
 * the imprint whole: its near plane is the imprint's outer face, its far plane the inner one, so the
 * depth it writes is the imprint's own (`depth` 1 at the outer face, 0 at the inner one, as the engine's
 * reversed depth reads).
 *
 * The page is the rectangle `uv` (`x0, y0, x1, y1`) of the imprint's UV, the imprint's width along its
 * first axis and its height along its second, the first row of the picture at the top of the imprint
 * (`v` 0). Its clip space maps the page onto the whole of [-1, 1] in x and y, and the imprint's depth
 * onto [0, 1]: `clip = M · (p - anchor)` for a world point `p` in metres, `M` the matrix `viewProjection`
 * holds by column. The anchor is the imprint's centre, so that a matrix of floats holds an imprint far from the
 * origin to the same precision as one near it.
 *
 * The imprint's three axes make a left-handed frame (`axisX = axisZ × axisY`), so the view MIRRORS the world:
 * the winding of a triangle on its picture is the opposite of the one a camera that looks along
 * `-axisZ` would see. The raster that culls by the material's side takes it into account (`imprintWinding`).
 */

/** The view of one page of an imprint. */
export interface ImprintView {
  /** The imprint's centre in metres: the point the matrix is relative to. */
  readonly anchor: readonly [number, number, number]
  /** World metres minus the anchor to the page's clip space, by column. */
  readonly viewProjection: Float64Array
  /** Where the page's picture goes in the capture atlas, in texels. */
  readonly rect: AtlasRect
}

/** The orthographic view of the page of `imprint` covering `uv` of it, picturing into `rect` of the
 *  capture atlas. */
export function imprintPageView(
  imprint: Imprint,
  uv: readonly [number, number, number, number],
  rect: AtlasRect,
): ImprintView {
  const [u0, v0, u1, v1] = uv
  const half = [imprint.extent[0] / CM, imprint.extent[1] / CM, imprint.extent[2] / CM]
  const xHalf = (u1 - u0) * half[0],
    yHalf = (v1 - v0) * half[1],
    zHalf = 2 * half[2]
  const xCentre = (u0 + u1 - 1) * half[0],
    yCentre = -(v0 + v1 - 1) * half[1]
  const m = new Float64Array(16)
  for (let j = 0; j < 3; j++) {
    m[j * 4] = imprint.axisX[j] / xHalf
    m[j * 4 + 1] = imprint.axisY[j] / yHalf
    m[j * 4 + 2] = imprint.axisZ[j] / zHalf
  }
  m[12] = -xCentre / xHalf
  m[13] = -yCentre / yHalf
  m[14] = 0.5
  m[15] = 1
  return {
    anchor: [imprint.origin[0] / CM, imprint.origin[1] / CM, imprint.origin[2] / CM],
    viewProjection: m,
    rect,
  }
}
