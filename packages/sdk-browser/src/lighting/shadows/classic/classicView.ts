import { clamp } from '../../../../../math/src/scalar/reals.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { VSM_CM_PER_UNIT, VSM_UNIT_PER_CM } from '../vsm/constants.ts'
import { DEFAULT_SHADOW_BIAS } from '../../../../../sdk-core/src/scene/light/fields.ts'
import {
  DEFAULT_SUN_CASCADES,
  cascadeCount,
  cascadeDistance,
  shadowFadeout,
  type SunCascadeSettings,
  type ViewCascadeSettings,
  type Written,
} from './cascadeSplits.ts'

/**
 * THE CLASSIC SHADOWS' WORDS IN THE PROJECTION'S VIEW (`VsmProjectionView.classic`, read by `classicTraceWgsl.ts`): twenty vec4s a frame, written while the shadows are classic
 * (`shadowVirtualEnable` off) and left zero otherwise. Slot `i` of the eight suns takes two: its cascades' distance (in the shader's units), exponent, fade (a share of a cascade, the view's
 * transition scale in it) and count, then its first map id, a spare, and the depth its shadow starts to fade out at and that fade's inverse length (`shadowFadeout`, 0 for none);
 * then the receiver-side biases — a sun's, a point light's, a spot's transition — and the view's near plane. The casters' own depth biases (a cascade's, a spot's) are taken where they are drawn (`atlas/drawBias.ts`).
 */
export const CLASSIC_SUN_SLOTS = 8
/** The vec4s of the block. */
export const CLASSIC_VEC4S = 20
/** The factors a light's own shadow biases take, 0 to this (`SceneLight.shadowBias`, `shadowSlopeBias`). */
export const BIAS_FACTOR_MAX = 4
/** The bits of each bias factor in the word, and of the sharpening between them (`SceneLight.shadowSharpen`, 0 to 1). */
export const CLASSIC_BIAS_BITS = 12
export const CLASSIC_SHARPEN_BITS = 8
/** `x` over `most`, held to [0, 1], as a whole number of `bits` bits. */
const unorm = (x: number, most: number, bits: number) =>
  Math.round(clamp(x / most, 0, 1) * (2 ** bits - 1))

/** A light's two bias factors and the sharpening of its filter packed in a word, as the shader unpacks them (`classicUserBias`): the bias in the
 *  low `CLASSIC_BIAS_BITS` bits, the sharpening in the `CLASSIC_SHARPEN_BITS` above, the slope's factor in the top bits, each a share of its
 *  greatest (`BIAS_FACTOR_MAX`, 1). Read as a float, its bits may be a NaN's or a subnormal's (a slope of 4 or 2): it rides in a word lane
 *  (`VsmProjectionLight.sourceWord`), never a float one. */
export const classicBiasWord = (
  bias = DEFAULT_SHADOW_BIAS,
  slope = DEFAULT_SHADOW_BIAS,
  sharpen = 0,
) =>
  (unorm(bias, BIAS_FACTOR_MAX, CLASSIC_BIAS_BITS) +
    unorm(sharpen, 1, CLASSIC_SHARPEN_BITS) * 2 ** CLASSIC_BIAS_BITS +
    unorm(slope, BIAS_FACTOR_MAX, CLASSIC_BIAS_BITS) *
      2 ** (CLASSIC_BIAS_BITS + CLASSIC_SHARPEN_BITS)) >>>
  0

/** A sun of the frame: its first map's id and the settings of its cascades. */
export interface ClassicSun {
  readonly mapId: number
  readonly cascades?: SunCascadeSettings
}

/** The settings the words are written from. */
export type ClassicSettings = Pick<
  ShadowValues,
  | 'shadowDistanceScale'
  | 'shadowCsmMaxCascades'
  | 'shadowCsmTransitionScale'
  | 'shadowMaxCsmResolution'
  | 'shadowCsmDepthBias'
  | 'shadowCsmReceiverBias'
  | 'shadowPointLightDepthBias'
  | 'shadowPointLightSlopeScaleDepthBias'
  | 'shadowSpotLightTransitionScale'
  | 'shadowSpotLightReceiverBias'
  | FieldReachSettings
>

/** The view's settings a sun's distance-field cascade reaches by. */
type FieldReachSettings =
  'distanceFieldShadowing' | 'distanceFieldShadowQuality' | 'distanceFieldDistanceScale'

/** Where a sun's distance-field cascade ends under the view's settings, centimetres: its distance (`fieldDistance`) times the view's
 *  scale, 0 where the view draws no distance-field shadow (`distanceFieldShadowing`, `distanceFieldShadowQuality`). */
export const fieldReachOf = (
  sun: SunCascadeSettings,
  shadows: Pick<ShadowValues, FieldReachSettings>,
) => (writeFieldReach(sun, shadows, reached), reached.reach)

/** The reach `fieldReachOf` hands back, written at each call. */
const reached = { reach: 0 }

/** `fieldReachOf` written into `into.reach`: a frame that reads it into its own record hands no reach back from a call, which would be
 *  boxed where the optimiser leaves the call in place. */
export function writeFieldReach(
  sun: SunCascadeSettings,
  shadows: Pick<ShadowValues, FieldReachSettings>,
  into: { reach: number },
) {
  into.reach =
    shadows.distanceFieldShadowing && shadows.distanceFieldShadowQuality > 0
      ? (sun.fieldDistance ?? 0) * shadows.distanceFieldDistanceScale
      : 0
}

/** The cascade settings the view reads: its distance scale, the most cascades, the transition scale, and its near plane in centimetres. */
export function viewCascadesOf(
  shadows: ClassicSettings,
  nearCentimetres: number,
  into: Written<ViewCascadeSettings> = {
    distanceScale: 0,
    maxCascades: 0,
    transitionScale: 0,
    near: 0,
  },
): ViewCascadeSettings {
  into.distanceScale = shadows.shadowDistanceScale
  into.maxCascades = shadows.shadowCsmMaxCascades
  into.transitionScale = shadows.shadowCsmTransitionScale
  into.near = nearCentimetres
  return into
}

/** `viewCascadesOf` of a camera, its near plane read here and brought to centimetres (`nearInCentimetres`'s unit): a frame hands the
 *  camera, no near plane, which a call boxes where the optimiser leaves it in place. */
export function viewCascadesAt(
  shadows: ClassicSettings,
  cam: { readonly near: number },
  into: Written<ViewCascadeSettings>,
): ViewCascadeSettings {
  viewCascadesOf(shadows, 0, into)
  into.near = cam.near * VSM_CM_PER_UNIT
  return into
}

/** Writes the block into `out` from word `at`: the first `CLASSIC_SUN_SLOTS` of `suns`, the settings, the near plane `nearCentimetres` and the resolution the cascades are drawn at (`cascadeResolutionIn`). */
export function writeClassicView(
  out: Float32Array,
  at: number,
  suns: readonly ClassicSun[],
  shadows: ClassicSettings,
  nearCentimetres: number,
  cascadeResolution = shadows.shadowMaxCsmResolution,
) {
  out.fill(0, at, at + 4 * CLASSIC_VEC4S)
  const view = viewCascadesOf(shadows, nearCentimetres)
  const transitionScale = clamp(view.transitionScale, 0, 2)
  for (let slot = 0; slot < CLASSIC_SUN_SLOTS; slot++) {
    const sun = suns[slot]
    const o = at + 8 * slot
    out[o + 4] = -1
    if (!sun) continue
    const settings = sun.cascades ?? DEFAULT_SUN_CASCADES
    out[o] = cascadeDistance(settings, view) * VSM_UNIT_PER_CM
    out[o + 1] = settings.exponent
    out[o + 2] = settings.transitionFraction * transitionScale
    out[o + 3] = cascadeCount(settings, view)
    out[o + 4] = sun.mapId
    // Where its shadow fades out to the light unshadowed: the depth the fade starts at and its inverse length, 0 for none.
    const [near, far] = shadowFadeout(settings, view, fieldReachOf(settings, shadows))
    out[o + 6] = near * VSM_UNIT_PER_CM
    out[o + 7] = far > near ? 1 / ((far - near) * VSM_UNIT_PER_CM) : 0
  }
  const bias = at + 4 * 16
  out[bias] = shadows.shadowCsmDepthBias
  out[bias + 2] = shadows.shadowCsmReceiverBias
  out[bias + 3] = cascadeResolution
  out[bias + 4] = shadows.shadowPointLightDepthBias
  out[bias + 5] = shadows.shadowPointLightSlopeScaleDepthBias
  out[bias + 10] = shadows.shadowSpotLightTransitionScale
  out[bias + 11] = shadows.shadowSpotLightReceiverBias
  out[bias + 12] = nearCentimetres * VSM_UNIT_PER_CM
}
