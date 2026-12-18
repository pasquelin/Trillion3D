import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { hypot3 } from '../../../../math/src/float/hypot.ts'
import { srgbToLinear } from '../../../../math/src/color/color.ts'
import { GUIDE_GRID_LEVELS, type GuideGridLook } from './guideGrid.ts'

/**
 * What a ground grid is drawn from, written for one view (`writeGridView`): the plane seen from the
 * view as the map from a pixel to the plane, the view's sizes, and the grid's look in pixels of the
 * image. A pixel's point on the plane is a projective map of its place on the screen: with `G` the
 * inverse of the map of the plane onto the screen, `G · (column, row, 1) = (X, Z, W)`, the point
 * `(X / W, Z / W)` and `W` one over the distance ahead of the eye (the clip `w`), so that the
 * pixel's depth is affine in `(X, Z, W)` and the haze, read on `W`, goes evenly along the screen.
 * The map is taken about the eye's foot on the plane, worked out in double precision, so that the
 * numbers the GPU reads are the size of what is seen near the eye, whatever its distance to the
 * origin; each size's lines are placed by the fraction of the foot's place over its step, worked
 * out in double precision too.
 *
 * Floats: the viewport and its jitter (0), the size the scene depth was drawn at (4), the foot (6),
 * the map `G` by its columns, each padded to four (8), the depth's row (20), the phases of the
 * sizes, two a vector (24), the widths and the share of their ink each class lays, in image pixels
 * (40, 44), the fade (48: gone, whole, one over `fadeWays`, the sizes), the haze and the step (52:
 * `W` at which the grid is gone, `W` from which it is whole, the step), the colours as light (56,
 * 60, 64, 68).
 */
export const GRID_UNIFORM_FLOATS = 72

/** Scratch, in double precision: the plane's pose, its y the plane's unit normal; the view, its
 *  map of the plane and that map's inverse. */
const pose = new Float64Array(16),
  fromView = new Float64Array(16),
  onScreen = new Float64Array(16),
  fromScreen = new Float64Array(16)
/** The eye's foot on the plane, in its frame; the foot's image (clip x, y, z, w); the map. */
const foot = [0, 0],
  image = [0, 0, 0, 0],
  map = new Float64Array(9),
  inverse = new Float64Array(9)

/** The sRGB colour `hex` as its light, three linear numbers, and an alpha of one, at `at`: the grid
 *  is laid over the display seen as light. */
function writeColor(into: Float32Array, at: number, hex: number) {
  into[at] = srgbToLinear(((hex >> 16) & 255) / 255)
  into[at + 1] = srgbToLinear(((hex >> 8) & 255) / 255)
  into[at + 2] = srgbToLinear((hex & 255) / 255)
  into[at + 3] = 1
}

/** The eye's foot on the plane, in its own frame, read from `fromScreen` (the inverse of the
 *  view's map of the plane): under the eye of a perspective — the eye is that inverse of
 *  `(0, 0, 1, 0)` —, else where the middle of the screen meets the plane, the origin where it
 *  never does. Whether the view is a perspective. */
function footOf() {
  const m = fromScreen
  const x = m[8]!,
    y = m[9]!,
    z = m[10]!,
    w = m[11]!
  if (Math.abs(w) > 1e-12 * hypot3(x, y, z)) {
    foot[0] = x / w
    foot[1] = z / w
    return true
  }
  // An orthographic view: from the middle of the screen at depth 0 along the run of the depth.
  const along = Math.abs(y) > 1e-12 ? -m[13]! / m[15]! / y : 0
  foot[0] = m[12]! / m[15]! + x * along
  foot[1] = m[14]! / m[15]! + z * along
  return false
}

/**
 * The map from a pixel to the plane (`map`, rows): the inverse of the map of the plane's x, z and
 * the foot onto clip x, y, w (`onScreen`'s columns 0 and 2, and `image`), times the map of a pixel
 * of an image `width` by `height` onto clip x and y: none, `false`, where the plane is seen edge on
 * (the eye on it) or posed flat to nothing, its determinant naught next to its entries.
 */
function writeMap(width: number, height: number) {
  const k = onScreen
  const a = k[0]!,
    b = k[8]!,
    c = image[0]!,
    d = k[1]!,
    e = k[9]!,
    f = image[1]!,
    g = k[3]!,
    h = k[11]!,
    i = image[3]!
  // The inverse's rows, by their cofactors over the determinant.
  inverse[0] = e * i - f * h
  inverse[1] = c * h - b * i
  inverse[2] = b * f - c * e
  inverse[3] = f * g - d * i
  inverse[4] = a * i - c * g
  inverse[5] = c * d - a * f
  inverse[6] = d * h - e * g
  inverse[7] = b * g - a * h
  inverse[8] = a * e - b * d
  const det = a * inverse[0] + b * inverse[3] + c * inverse[6]
  // Its entries' sizes, rows by rows: what the determinant is naught next to. Not a number where
  // the view has no map at all.
  const scale =
    (Math.abs(a) + Math.abs(b) + Math.abs(c)) *
    (Math.abs(d) + Math.abs(e) + Math.abs(f)) *
    (Math.abs(g) + Math.abs(h) + Math.abs(i))
  if (!(Math.abs(det) > DEGENERATE * scale)) return false
  // Each row times the pixel's map: clip x = 2 column / width − 1, clip y = 1 − 2 row / height.
  for (let r = 0; r < 3; r++) {
    const p = inverse[3 * r]! / det,
      q = inverse[3 * r + 1]! / det,
      s = inverse[3 * r + 2]! / det
    map[3 * r] = (2 * p) / width
    map[3 * r + 1] = (-2 * q) / height
    map[3 * r + 2] = s - p + q
  }
  return true
}

/** `plane` (a pose of sixteen) as `pose`, its y made the unit normal of its x and z: the plane is
 *  their span alone, a pose of any height or none mapped alike, its eye's height a distance. */
function poseOf(plane: ArrayLike<number>) {
  pose.set(plane as Float64Array)
  const nx = plane[2]! * plane[9]! - plane[1]! * plane[10]!,
    ny = plane[0]! * plane[10]! - plane[2]! * plane[8]!,
    nz = plane[1]! * plane[8]! - plane[0]! * plane[9]!
  const length = hypot3(nx, ny, nz)
  pose[4] = nx / length
  pose[5] = ny / length
  pose[6] = nz / length
  pose[7] = 0
}

/** The determinant of the map of the plane onto the screen, over the product of its rows' sizes,
 *  under which the plane is taken as seen edge on. */
const DEGENERATE = 1e-9

/**
 * Writes `into` (`GRID_UNIFORM_FLOATS`) for the grid of `look` on the plane `y = 0` of `plane` (a
 * pose of sixteen, column-major), seen through `viewProjection` over an image of `size` pixels at
 * `pixelRatio` image pixels to the CSS pixel, the scene depth drawn with `jitter` at `scene`:
 * whether the grid is drawn this image, none where its plane is seen edge on or posed flat to
 * nothing (no map from the screen onto it).
 */
export function writeGridView(
  into: Float32Array,
  viewProjection: ArrayLike<number>,
  plane: Float64Array,
  size: readonly number[],
  pixelRatio: number,
  look: GuideGridLook,
  jitter: ArrayLike<number>,
  scene: ArrayLike<number> = size,
) {
  fromView.set(viewProjection)
  poseOf(plane)
  multiplyMatrix4(onScreen, fromView, pose)
  invertMatrix4(fromScreen, onScreen)
  const perspective = footOf()
  const fx = foot[0]!,
    fz = foot[1]!
  for (let r = 0; r < 4; r++)
    image[r] = onScreen[r]! * fx + onScreen[8 + r]! * fz + onScreen[12 + r]!
  // The plane seen edge on, or posed flat to nothing: no map, nothing drawn this image.
  if (!writeMap(size[0]!, size[1]!)) return false
  into[0] = size[0]!
  into[1] = size[1]!
  into[2] = jitter[0]!
  into[3] = jitter[1]!
  into[4] = scene[0]!
  into[5] = scene[1]!
  into[6] = fx
  into[7] = fz
  for (let c = 0; c < 3; c++)
    for (let r = 0; r < 4; r++) into[8 + 4 * c + r] = r < 3 ? map[3 * r + c]! : 0
  into[20] = onScreen[2]!
  into[21] = onScreen[10]!
  into[22] = image[2]!
  into[23] = 0
  writePhases(into, look.step)
  writeLook(into, look, pixelRatio)
  writeHaze(into, perspective, look)
  return true
}

/** Each size's phase (24): the fraction of the foot's place over its step, across x and across z. */
function writePhases(into: Float32Array, step: number) {
  for (let level = 0; level < GUIDE_GRID_LEVELS; level++) {
    const size = step * 10 ** level
    for (let way = 0; way < 2; way++) {
      const at = foot[way]! / size
      into[24 + 2 * level + way] = at - Math.floor(at)
    }
  }
}

/** The class `k`'s width of `pixels` image pixels (40) and the share of its ink it lays (44): under
 *  a pixel, drawn one pixel wide and as much paler. */
function writeWidth(into: Float32Array, k: number, pixels: number) {
  into[40 + k] = Math.max(pixels, 1)
  into[44 + k] = Math.min(pixels, 1)
}

/** The widths and shares of each class (40, 44), the fade (48), the step (54), the colours. */
function writeLook(into: Float32Array, look: GuideGridLook, pixelRatio: number) {
  // The widths are pixels of the screen, whatever its density; the spaces, CSS pixels.
  writeWidth(into, 0, look.width)
  writeWidth(into, 1, look.majorWidth)
  writeWidth(into, 2, look.axisWidth)
  into[43] = into[47] = 0
  const gone = Math.min(look.fadeGone, look.fadeWhole) * pixelRatio
  into[48] = gone
  into[49] = Math.max(look.fadeWhole * pixelRatio, gone + 1e-3)
  into[50] = 1 / look.fadeWays
  into[51] = look.levels
  into[54] = look.step
  into[55] = 0
  writeColor(into, 56, look.color)
  writeColor(into, 60, look.majorColor)
  writeColor(into, 64, look.axisXColor)
  writeColor(into, 68, look.axisZColor)
}

/** The haze (52, 53): one over the distances ahead at which the grid is gone and from which it is
 *  whole, in heights of the eye over the plane (no less than `hazeLeast`); none in an orthographic
 *  view, which has no horizon. */
function writeHaze(into: Float32Array, perspective: boolean, look: GuideGridLook) {
  if (!perspective) {
    into[52] = -2
    into[53] = -1
    return
  }
  // The eye in the plane's frame is `fromScreen`'s image of (0, 0, 1, 0), straight over the foot:
  // its height there, along the plane's unit normal (`poseOf`), a distance in the world.
  const height = Math.max(Math.abs(fromScreen[9]! / fromScreen[11]!), look.hazeLeast)
  const whole = look.hazeWhole * height
  const gone = Math.max(look.hazeGone * height, whole * (1 + 1e-3), 1e-30)
  into[52] = 1 / gone
  into[53] = whole > 0 ? 1 / whole : 1e30
}
