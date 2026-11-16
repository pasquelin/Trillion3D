import { fieldsOf, refusal } from '../../contracts/nameMatch.ts'
import {
  ANY_NUMBER as ANY,
  flagSetting as flag,
  numberSetting as number,
  resolveSettings,
  rulesOf,
  type SettingValues,
  vectorSetting as vector,
  colourSetting as colour,
} from '../../contracts/settingRules.ts'

/**
 * The sun's light shafts, the sky module's: two effects of one machinery. The OCCLUSION darkens
 * the fog's inscattering (the haze, the volume and the fog together) where something near the eye
 * hides the light's direction; the BLOOM blurs the scene's bright colour away from the light and
 * adds it back onto the image. Both are drawn at a reduced size (`lightShaftDownsample`,
 * `../../modules/sky/quality.ts`, with the switch `lightShafts`), blurred radially toward the light by the passes
 * and the first distance `../../modules/sky/quality.ts` holds, by a directional light only. Run-time settings, as `../../contracts/settingRules.ts` says. Distances
 * are in metres.
 */

/** The samples of one radial blur pass: fixed, the renderer's value is read only. */
export const LIGHT_SHAFT_BLUR_SAMPLES = 12

/** The distance of the shafts' light from the eye along its direction, in metres: the renderer
 *  puts it at the largest world extent. */
export const LIGHT_SHAFT_LIGHT_DISTANCE = 87960930222.08

/**
 * The settings of a light by field (the light component's, with its defaults):
 * - `shaftOcclusion` (false): the light darkens the fog's inscattering; the sun part (`../../modules/sky/sunPart.ts`)
 *   turns it on;
 * - `shaftOcclusionDarkness` (0.05): what an occlusion of 0 maps to, 1 darkening nothing;
 * - `shaftOcclusionDepthRange` (1000): everything closer to the eye than this distance
 *   occludes the shafts;
 * - `shaftOverrideDirection` (0, 0, 0): when not nil, the direction the shafts come from instead of
 *   the light's own, normalised where it is used;
 * - `shaftBloom` (false): the light adds a bloom;
 * - `shaftBloomScale` (0.2): the factor on the added colour;
 * - `shaftBloomThreshold` (0): the brightness the image must pass, after exposure, to bloom;
 * - `shaftBloomMaxBrightness` (100): a brightness above it, after exposure, is brought down to it;
 * - `shaftBloomTint` (white, linear): the factor on the bloom's colour.
 * None of them is limited; the shader takes the inverse of the depth range.
 */
export const LIGHT_SHAFT_LIGHT_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Directional only: whether this light darkens the fog's inscattering where the scene hides it
     *  (light shafts). @defaultValue false */
    shaftOcclusion: flag('shaftOcclusion', false),
    /** Directional only: what a shaft occlusion of 0 maps to; 1 darkens nothing. @defaultValue
     *  0.05 */
    shaftOcclusionDarkness: number('shaftOcclusionDarkness', 0.05, ANY),
    /** Directional only: everything closer to the eye than this distance, in metres, occludes the
     *  shafts. @defaultValue 1000 */
    shaftOcclusionDepthRange: number('shaftOcclusionDepthRange', 1000, ANY),
    /** Directional only: a direction [x, y, z] the shafts come from instead of the light's own;
     *  zero, the default, keeps the light's. Takes an array of 3 finite numbers. @defaultValue [0,
     *  0, 0] */
    shaftOverrideDirection: vector('shaftOverrideDirection', [0, 0, 0]),
    /** Whether this light adds a bloom around itself (light shafts). @defaultValue false */
    shaftBloom: flag('shaftBloom', false),
    /** The factor on the colour the shaft bloom adds. @defaultValue 0.2 */
    shaftBloomScale: number('shaftBloomScale', 0.2, ANY),
    /** The brightness the image must pass, after exposure, to bloom. @defaultValue 0 */
    shaftBloomThreshold: number('shaftBloomThreshold', 0, ANY),
    /** A brightness above it, after exposure, is brought down to it. @defaultValue 100 */
    shaftBloomMaxBrightness: number('shaftBloomMaxBrightness', 100, ANY),
    /** A linear RGB colour [R, G, B] the shaft bloom's colour is multiplied by; white by default.
     *  Takes an array of 3 finite numbers, each of at least 0. @defaultValue [1, 1, 1] */
    shaftBloomTint: colour('shaftBloomTint', [1, 1, 1]),
  }))()

export type LightShaftLight = SettingValues<typeof LIGHT_SHAFT_LIGHT_RULES>

/** The light's settings, each its default when the fields hold none.
 *  @throws TypeError naming a field the light does not have, or a value a field does not take. */
export const resolveLightShaftLight = (fields: Readonly<Record<string, unknown>>) =>
  resolveSettings(
    LIGHT_SHAFT_LIGHT_RULES,
    fieldsOf(
      fields,
      Object.keys(LIGHT_SHAFT_LIGHT_RULES),
      'the light shafts of a light',
      refusal('light shafts'),
    ),
  )

/** The direction the shafts come from, written into `out`: the override, made unit, when it is not
 *  nil, else `direction`, the light's own (from the light toward the scene, as it shines), unit or
 *  not. Allocation-free. */
export function lightShaftDirection(
  light: LightShaftLight,
  direction: ArrayLike<number>,
  out: [number, number, number],
) {
  const override = light.shaftOverrideDirection
  const x = override[0],
    y = override[1],
    z = override[2]
  const squared = x * x + y * y + z * z
  if (!(squared > 0)) {
    out[0] = direction[0]
    out[1] = direction[1]
    out[2] = direction[2]
    return out
  }
  const length = Math.sqrt(squared)
  out[0] = x / length
  out[1] = y / length
  out[2] = z / length
  return out
}
