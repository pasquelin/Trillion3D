import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { DEG2RAD } from '../../../../../math/src/constants.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import {
  CAPSULE_PARAM_FLOATS,
  CAPSULE_PARAMS,
  CAPSULE_TILE,
  LIGHT_DIRECTION_GROUP,
  LIGHT_DIRECTION_PARAM_FLOATS,
  LIGHT_DIRECTION_PARAMS,
  UPSAMPLE_PARAMS,
} from './layout.ts'

/**
 * WHAT A CAPSULE SHADOW PASS IS GIVEN: the sizes of its textures and its dispatch, the light's numbers, and the words of its uniform
 * (`layout.ts`), worked out on the CPU.
 *
 * The shadow factors are computed at a fraction of the image, half each way unless the full resolution is asked, by tiles of
 * `CAPSULE_TILE` pixels a side; the tiles that meet a shape are drawn again at the image's resolution (`upsampleWgsl.ts`).
 */

/** The side of a pixel of the shadow factors in the image's pixels. */
export const capsuleDownsample = (fullResolution: boolean) => (fullResolution ? 1 : 2)

/** The size of the shadow factors' texture for an image of `extent` pixels: rounded up, so that the last row and column of an image of odd size are covered
 *  (the reference rounds down, `CapsuleShadowRendering.cpp:159,545`, and loses them: a bug of its, not ported). */
export function capsuleFactorsSize(
  extent: readonly [number, number],
  downsample: number,
  out: [number, number] = [0, 0],
) {
  out[0] = ceilDiv(extent[0], downsample)
  out[1] = ceilDiv(extent[1], downsample)
  return out
}

/** The factors' size a pass reads, written over (`capsuleGrid`, `writeUpsampleParams`). */
const factors: [number, number] = [0, 0]

/** The tiles a pass covers (`capsuleGrid`): its size in the factors' pixels and its tiles each way. */
export interface CapsuleGrid {
  width: number
  height: number
  tilesAcross: number
  tilesDown: number
}

/** The size, in the factors' pixels, of the pass over a rectangle of `size` image pixels, and the tiles that cover it, written into `out`.
 *  A pass over a light's rectangle always has one tile; the pass over the whole view (`atLeastOne` off) has what the rectangle asks. */
export function capsuleGrid(
  size: readonly [number, number],
  downsample: number,
  atLeastOne: boolean,
  out: CapsuleGrid = { width: 0, height: 0, tilesAcross: 0, tilesDown: 0 },
) {
  capsuleFactorsSize(size, downsample, factors)
  // Read by index: a list taken apart walks an iterator, made at each pass.
  const width = factors[0],
    height = factors[1]
  const across = ceilDiv(width, CAPSULE_TILE)
  const down = ceilDiv(height, CAPSULE_TILE)
  out.width = width
  out.height = height
  out.tilesAcross = atLeastOne ? Math.max(across, 1) : across
  out.tilesDown = atLeastOne ? Math.max(down, 1) : down
  return out
}

/** The groups of the pass that derives the shapes' light directions. */
export const lightDirectionGroups = (records: number) => ceilDiv(records, LIGHT_DIRECTION_GROUP)

/** A source radius of 0 would make the cone trace blind; this one, 20 centimetres, is taken instead. */
const DEFAULT_SOURCE_RADIUS = 0.2
/** The least source radius, a hundredth of a millimetre: shorter gives no penumbra. */
const LEAST_SOURCE_RADIUS = 1e-5

/** The radius of a light's source in metres as the trace reads it: 0 is 20 centimetres, else it is held between a millimetre and a quarter of the light's
 *  radius (`invRadius`, the inverse of its radius; 0 for a light with none, no upper bound then). */
function capsuleSourceRadius(sourceRadius: number, invRadius: number) {
  if (sourceRadius === 0) return DEFAULT_SOURCE_RADIUS
  const most = 1 / (4 * invRadius)
  return sourceRadius < LEAST_SOURCE_RADIUS
    ? LEAST_SOURCE_RADIUS
    : sourceRadius < most
      ? sourceRadius
      : most
}

/** The angle, in radians, of a directional light's cone: five times its source angle, held between 1 and 30 degrees. */
const capsuleSourceAngle = (sourceAngleDegrees: number) =>
  clamp(sourceAngleDegrees * 5, 1, 30) * DEG2RAD

/** The slope of the fade after the cosine `cos` where the indirect shadow starts to fade; a fade
 *  angle of 0 makes it infinite, so it is held finite. */
const fadeSlope = (cos: number) => 1 / Math.max(1 - cos, 1e-6)

/** A light a pass casts the shadows of, in the world's metres. */
export interface CapsuleLight {
  readonly directional: boolean
  readonly position: readonly [number, number, number]
  /** The unit vector from the pixel toward a directional light. */
  readonly direction: readonly [number, number, number]
  readonly invRadius: number
  readonly sourceRadius: number
  /** In degrees. */
  readonly sourceAngle: number
}

/** What a pass needs to write its uniform. */
export interface CapsulePass {
  /** The matrix that takes a clip position to the view's. */
  readonly clipToView: ArrayLike<number>
  readonly viewToWorld: ArrayLike<number>
  /** The translation added to every world position: the view's, so the pass works near the origin. */
  readonly preViewTranslation: readonly [number, number, number]
  readonly perspective: boolean
  /** The view's rectangle in the image, and the pass's: first pixel and size. */
  readonly viewport: readonly [number, number, number, number]
  readonly scissor: readonly [number, number, number, number]
  readonly downsample: number
  readonly maxOcclusionDistance: number
  readonly shapeCount: number
  readonly tilesAcross: number
  readonly tilesDown: number
  readonly fadeAngle: number
  /** The meshes with a distance field that cast the indirect shadow (`casters`). */
  readonly casterCount: number
  /** The depth terms of the image (`capsuleDepthTerms`). */
  readonly depth: readonly [number, number, number]
  /** The intensity of the shadow on the surface of a caster, from 0 to 1. */
  readonly selfShadowIntensity: number
  /** The light of a direct pass; none for an indirect one. */
  readonly light?: CapsuleLight
}

/** Writes the three numbers of `three` at `at` of `out`; the fourth word is the caller's. */
function copyThree(out: Float32Array, at: number, three: ArrayLike<number>) {
  out[at] = three[0]
  out[at + 1] = three[1]
  out[at + 2] = three[2]
}

/** Writes the four numbers of `four` at `at` of `out`. */
function copyFour(out: Float32Array, at: number, four: ArrayLike<number>) {
  out[at] = four[0]
  out[at + 1] = four[1]
  out[at + 2] = four[2]
  out[at + 3] = four[3]
}

/** Writes the uniform of `pass` into `out` (`CAPSULE_PARAM_FLOATS` floats), word by word: nothing
 *  made, and no number handed to a call that might box it. */
export function writeCapsuleParams(out: Float32Array, pass: CapsulePass) {
  const { preViewTranslation: pre, light, depth } = pass
  for (let i = 0; i < 16; i++) {
    out[CAPSULE_PARAMS.clipToView + i] = pass.clipToView[i]
    out[CAPSULE_PARAMS.viewToTranslatedWorld + i] = pass.viewToWorld[i]
  }
  for (let axis = 0; axis < 3; axis++)
    out[CAPSULE_PARAMS.viewToTranslatedWorld + 12 + axis] += pre[axis]
  const at = CAPSULE_PARAMS.lightPosition,
    aim = CAPSULE_PARAMS.lightAim
  if (light) {
    out[at] = light.position[0] + pre[0]
    out[at + 1] = light.position[1] + pre[1]
    out[at + 2] = light.position[2] + pre[2]
    out[at + 3] = light.invRadius
    copyThree(out, aim, light.direction)
    out[aim + 3] = capsuleSourceAngle(light.sourceAngle)
  } else {
    out.fill(0, at, at + 8)
  }
  copyFour(out, CAPSULE_PARAMS.viewport, pass.viewport)
  copyFour(out, CAPSULE_PARAMS.scissor, pass.scissor)
  const shape = CAPSULE_PARAMS.shape
  out[shape] = light ? capsuleSourceRadius(light.sourceRadius, light.invRadius) : 0
  out[shape + 1] = pass.maxOcclusionDistance
  out[shape + 2] = pass.downsample
  out[shape + 3] = pass.shapeCount
  const fade = CAPSULE_PARAMS.fade,
    cos = Math.cos(pass.fadeAngle)
  out[fade] = cos
  out[fade + 1] = fadeSlope(cos)
  out[fade + 2] = pass.casterCount
  out[fade + 3] = 0
  copyThree(out, CAPSULE_PARAMS.depth, depth)
  out[CAPSULE_PARAMS.depth + 3] = 0
  copyThree(out, CAPSULE_PARAMS.translation, pre)
  out[CAPSULE_PARAMS.translation + 3] = 0
  const extra = CAPSULE_PARAMS.extra
  out[extra] = pass.tilesAcross
  out[extra + 1] = pass.tilesDown
  out[extra + 2] = pass.selfShadowIntensity
  out[extra + 3] = pass.perspective ? 1 : 0
  return out
}

/** A uniform's words, zeroed. */
export const createCapsuleParams = () => new Float32Array(CAPSULE_PARAM_FLOATS)

/** How the sky light gives the indirect shadow its direction: 0 no sky light, or one whose own lighting is baked in; 1 a stationary one, the
 *  unoccluded direction its volumetric lightmap holds; 2 one that captures the scene as it is drawn, the direction its harmonics are strongest in. */
export const skyLightMode = (
  sky: { wantsStaticShadowing: boolean; realTimeCapture: boolean } | undefined,
) => (sky?.realTimeCapture ? 2 : sky?.wantsStaticShadowing ? 1 : 0)

/** The uniform of the pass that derives light directions: `records` records, the sky light's `mode` (`skyLightMode`) and the settings. */
export function writeLightDirectionParams(
  out: Float32Array,
  records: number,
  mode: number,
  settings: {
    capsuleIndirectConeAngle: number
    capsuleSkyAngleScale: number
    capsuleMinSkyAngle: number
  },
) {
  const words = wordsOf(out)
  words[LIGHT_DIRECTION_PARAMS.counts] = records
  words[LIGHT_DIRECTION_PARAMS.counts + 1] = mode
  out[LIGHT_DIRECTION_PARAMS.angles] = settings.capsuleIndirectConeAngle
  out[LIGHT_DIRECTION_PARAMS.angles + 1] = settings.capsuleSkyAngleScale
  out[LIGHT_DIRECTION_PARAMS.angles + 2] = settings.capsuleMinSkyAngle
  return out
}

/** The words of each block of the light directions' parameters, viewed once (`writeLightDirectionParams`). */
const blockWords = new WeakMap<Float32Array, Uint32Array>()
function wordsOf(out: Float32Array) {
  let words = blockWords.get(out)
  if (!words)
    blockWords.set(
      out,
      (words = new Uint32Array(out.buffer, out.byteOffset, LIGHT_DIRECTION_PARAM_FLOATS)),
    )
  return words
}

/** How a device depth turns into a distance in metres along the view's axis: for a perspective view the near plane and 1 (the depth is the near plane over the
 *  device depth), for an orthographic one the far less the near and the near, and 0. Written into `out`. */
export function capsuleDepthTerms(
  image: { perspective: boolean; near: number; far: number },
  out: [number, number, number] = [0, 0, 0],
) {
  out[0] = image.perspective ? image.near : image.far - image.near
  out[1] = image.perspective ? 0 : image.near
  out[2] = image.perspective ? 1 : 0
  return out
}

/** The matrix that takes a clip position of an image to its view's (the projection's inverse), written into `out`. */
export const capsuleClipToView = (out: Float64Array, image: { projection: ArrayLike<number> }) =>
  invertMatrix4(out, image.projection)

/** What the upsample draw needs to write its uniform. */
export interface CapsuleUpsample {
  /** The pass's rectangle in the image: first pixel and size. */
  readonly scissor: readonly [number, number, number, number]
  readonly viewport: readonly [number, number, number, number]
  /** The image's size in pixels. */
  readonly extent: readonly [number, number]
  readonly downsample: number
  /** The factors' rectangle the pass wrote, in the factors' pixels. */
  readonly grid: {
    readonly width: number
    readonly height: number
    readonly tilesAcross: number
    readonly tilesDown: number
  }
  /** Whether the output is a light's attenuation. */
  readonly attenuation: boolean
  readonly selfShadowIntensity: number
  /** The layer of the suns' mask a composition writes. */
  readonly layer?: number
  readonly depth: readonly [number, number, number]
}

/** Writes the uniform of the upsample draw into `out` (`UPSAMPLE_PARAM_FLOATS` floats), word by word: nothing made, and no number handed
 *  to a call that might box it. */
export function writeUpsampleParams(out: Float32Array, upsample: CapsuleUpsample) {
  const width = upsample.extent[0],
    height = upsample.extent[1]
  const low = capsuleFactorsSize(upsample.extent, upsample.downsample, factors)
  copyFour(out, UPSAMPLE_PARAMS.scissor, upsample.scissor)
  const buffer = UPSAMPLE_PARAMS.buffer
  out[buffer] = width
  out[buffer + 1] = height
  out[buffer + 2] = 1 / width
  out[buffer + 3] = 1 / height
  const lows = UPSAMPLE_PARAMS.low
  out[lows] = low[0]
  out[lows + 1] = low[1]
  out[lows + 2] = low[0] - 1
  out[lows + 3] = low[1] - 1
  const tile = UPSAMPLE_PARAMS.tile
  out[tile] = upsample.grid.tilesAcross
  out[tile + 1] = upsample.grid.tilesDown
  out[tile + 2] = CAPSULE_TILE * upsample.downsample
  out[tile + 3] = upsample.attenuation ? 1 : 0
  copyFour(out, UPSAMPLE_PARAMS.viewport, upsample.viewport)
  const shading = UPSAMPLE_PARAMS.shading
  out[shading] = upsample.selfShadowIntensity
  out[shading + 1] = upsample.downsample
  out[shading + 2] = upsample.layer ?? 0
  out[shading + 3] = 0
  copyThree(out, UPSAMPLE_PARAMS.depth, upsample.depth)
  out[UPSAMPLE_PARAMS.depth + 3] = 0
  return out
}
