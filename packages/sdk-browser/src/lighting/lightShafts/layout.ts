import { clipPixelX, clipPixelY } from '../../../../math/src/projection/clip.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import {
  LIGHT_SHAFT_LIGHT_DISTANCE,
  lightShaftDirection,
  type LightShaftLight,
} from '../../../../sdk-core/src/scene/light/lightShaftRules.ts'
import type { ImageSize, Size } from '../../modules/sky/read/engine.ts'
import { putVec4 } from '../../gpu/core/fieldLayout.ts'

/**
 * WHAT THE LIGHT SHAFTS ARE MADE OF, the one table every pass reads: the shafts are drawn in a
 * texture a fixed factor under the view's size per axis (`lightShaftDownsample`, `./quality.ts`),
 * four passes deep at most — the reduction, the temporal filter, the radial blurs, the end — and
 * the view's rect is the origin of every texture.
 */

/** The shafts' images: three half floats and a one, the blur's and the bloom's colour with an
 *  occlusion mask in the first channel. The reference draws them in 11-11-10 floats; this format
 *  loses nothing against it and is rendered on every device. */
export const LIGHT_SHAFT_FORMAT: GPUTextureFormat = 'rgba16float'

/** The occlusion mask the fog reads, one half float: only the first channel of the reference's
 *  image is read. */
export const LIGHT_SHAFT_MASK_FORMAT: GPUTextureFormat = 'r16float'

/** The texture the fog reads where no mask is drawn: white, so the mask multiplies by 1. */
export const LIGHT_SHAFT_NO_MASK = { format: 'r8unorm', fill: 255 } as const

/** The factors the reduction is cut to: the renderer clamps the setting. */
const LEAST_DOWNSAMPLE = 1,
  MOST_DOWNSAMPLE = 8

/** A size written in place. */
interface HeldSize {
  width: number
  height: number
}

/** `out` made `width × height`. */
function setSize(out: HeldSize, width: number, height: number) {
  out.width = width
  out.height = height
}

/** `out` made `size` divided by `by` per axis, rounded up, one pixel at least. */
const reduceInto = (out: HeldSize, size: Size, by: number) =>
  setSize(out, Math.max(1, ceilDiv(size.width, by)), Math.max(1, ceilDiv(size.height, by)))

/** The sizes the passes work at, for a view of `view` pixels in a target allocated at `allocated`. */
export interface LightShaftSizes {
  /** The lit image and the scene's depth: the target's texture, and the part the view fills. */
  readonly scene: ImageSize
  /** The shafts' image, a factor under it, each size divided by the factor and rounded up, one
   *  pixel at least. */
  readonly shaft: ImageSize
  /** The downsample factor the passes use: the setting held to 1..8. */
  readonly factor: number
}

/** Sizes written in place by each image (`lightShaftPassSizes`): a reader that keeps one copies it. */
export interface HeldLightShaftSizes extends LightShaftSizes {
  readonly scene: { readonly texture: HeldSize; readonly view: HeldSize }
  readonly shaft: { readonly texture: HeldSize; readonly view: HeldSize }
  factor: number
}

/** Sizes of nothing yet, for `lightShaftPassSizes` to write. */
export const heldLightShaftSizes = (): HeldLightShaftSizes => ({
  scene: { texture: { width: 0, height: 0 }, view: { width: 0, height: 0 } },
  shaft: { texture: { width: 0, height: 0 }, view: { width: 0, height: 0 } },
  factor: 1,
})

/** The sizes of a view of `view` pixels in a target allocated at `allocated`, written into `out`
 *  (new sizes by default): allocation-free with one. */
export function lightShaftPassSizes(
  allocated: Size,
  view: Size,
  downsample: number,
  out = heldLightShaftSizes(),
) {
  const factor = clamp(downsample, LEAST_DOWNSAMPLE, MOST_DOWNSAMPLE)
  setSize(out.scene.texture, allocated.width, allocated.height)
  setSize(out.scene.view, view.width, view.height)
  reduceInto(out.shaft.texture, allocated, factor)
  reduceInto(out.shaft.view, view, factor)
  out.factor = factor
  return out
}

/** The pixel of the view the light's blur starts at, and whether the light is in front of the eye. */
export interface LightShaftOrigin {
  /** The clip `w` of the light: the light is drawn only when above 0. */
  readonly w: number
  /** The light's pixel in the view, from its top left; far off the view for a light to its side. */
  readonly pixel: readonly [number, number]
}

/** An origin written in place by each image (`lightShaftOrigin`). */
export interface HeldLightShaftOrigin extends LightShaftOrigin {
  w: number
  readonly pixel: [number, number]
}

/** The direction the shafts come from, written by each call (`lightShaftDirection`). */
const toward: [number, number, number] = [0, 0, 0]

/**
 * Where the shafts' light stands in the view, written into `out`: the point at
 * `LIGHT_SHAFT_LIGHT_DISTANCE` metres from `eye`, back along `direction` (the direction the light
 * shines in, or its override), through `viewProjection` (column-major, in the space `eye` is in,
 * jittered when the view is), its clip `x` and `y` over `w` mapped across the `view` pixels with
 * `y` down. Allocation-free.
 */
export function lightShaftOrigin(
  viewProjection: ArrayLike<number>,
  eye: ArrayLike<number>,
  light: LightShaftLight,
  direction: ArrayLike<number>,
  view: Size,
  out: HeldLightShaftOrigin,
) {
  const d = lightShaftDirection(light, direction, toward)
  const x = eye[0] - d[0] * LIGHT_SHAFT_LIGHT_DISTANCE,
    y = eye[1] - d[1] * LIGHT_SHAFT_LIGHT_DISTANCE,
    z = eye[2] - d[2] * LIGHT_SHAFT_LIGHT_DISTANCE
  const m = viewProjection
  const w = m[3] * x + m[7] * y + m[11] * z + m[15]
  out.w = w
  out.pixel[0] = clipPixelX(m[0] * x + m[4] * y + m[8] * z + m[12], w, view.width)
  out.pixel[1] = clipPixelY(m[1] * x + m[5] * y + m[9] * z + m[13], w, view.height)
  return out
}

/** The aspect ratio of the shafts' image along `x`: the part of the texture the view fills. */
export const lightShaftAspectX = (shaft: ImageSize) => shaft.view.width / shaft.texture.width

/** The same along `y`, scaled by the texture's width over its height. */
export const lightShaftAspectY = (shaft: ImageSize) =>
  (shaft.texture.width * (shaft.view.height / shaft.texture.height)) / shaft.texture.height

/** The bounds of the reads of the shafts' image, in texture coordinates, half a texel inside the
 *  view's edge: `(minX, minY, maxX, maxY)`, written at `out[at..at + 4]`. */
export function writeLightShaftBounds(out: Float32Array, at: number, shaft: ImageSize) {
  const { texture, view } = shaft
  putVec4(
    out,
    at,
    0.5 / texture.width,
    0.5 / texture.height,
    (view.width - 0.5) / texture.width,
    (view.height - 0.5) / texture.height,
  )
}

/** The texture coordinates of a pass's pixel are its pixel centre times these two numbers, written
 *  at `out[at..at + 2]`, zeros after: the input's view over the pixels the pass writes, over the
 *  input's texture, per axis. */
export function writeLightShaftUvPerPixel(
  out: Float32Array,
  at: number,
  input: ImageSize,
  written: Size,
) {
  putVec4(
    out,
    at,
    input.view.width / (written.width * input.texture.width),
    input.view.height / (written.height * input.texture.height),
    0,
    0,
  )
}
