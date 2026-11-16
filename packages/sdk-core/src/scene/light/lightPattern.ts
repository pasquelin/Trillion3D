import { EngineError } from '../../contracts/cache.ts'
import { nonNegativeSetting, positiveSetting, rulesOf } from '../../contracts/settingRules.ts'
import { isFiniteNumber } from '../../../../math/src/scalar/reals.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import type { SceneLight } from './contracts.ts'
import { validateRuledNumber } from './ruledFields.ts'

/**
 * The defaults of a light's light pattern, the reference's, in the engine's metres: the scale
 * 1024 cm (10.24 m) a side, the fade distance 100000 cm (1 km), the brightness of a light whose
 * light pattern is disabled or faded out one half, and no cone for a rectangle.
 */
export const LIGHT_PATTERN_DEFAULTS = {
  scale: [10.24, 10.24, 10.24],
  fadeDistance: 1000,
  disabledBrightness: 0.5,
  coneAngle: 0,
} as const

/** The rules of a light pattern's numbers (`lightNumberRules.ts`): a fade distance above 0, a
 *  disabled brightness and a rectangle's cone angle of at least 0. */
export const LIGHT_PATTERN_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The distance in metres from the eye past which the light pattern has faded over a fifth of
     *  it to `lightPatternDisabledBrightness`; 1000. Takes a finite number above 0. @defaultValue
     *  1000 */
    lightPatternFadeDistance: positiveSetting(
      'lightPatternFadeDistance',
      LIGHT_PATTERN_DEFAULTS.fadeDistance,
    ),
    /** The brightness of the light where its light pattern is faded out; 0.5. Takes a finite
     *  number of at least 0. @defaultValue 0.5 */
    lightPatternDisabledBrightness: nonNegativeSetting(
      'lightPatternDisabledBrightness',
      LIGHT_PATTERN_DEFAULTS.disabledBrightness,
    ),
    /** A rectangle's light pattern cone, its half-angle in degrees, at most 89; 0, the default,
     *  lays it flat on the face's plane. Takes a finite number of at least 0. @defaultValue 0 */
    lightPatternConeAngle: nonNegativeSetting(
      'lightPatternConeAngle',
      LIGHT_PATTERN_DEFAULTS.coneAngle,
    ),
  }))()

/** The widest cone, in degrees, a rectangle's light pattern opens: the reference clamps to it. */
const LIGHT_PATTERN_CONE_LIMIT = 89

/** The kinds of light a light pattern exists for besides the rectangle's cone: all of them. */
const FIELDS = [
  'lightPatternScale',
  'lightPatternFadeDistance',
  'lightPatternDisabledBrightness',
  'lightPatternConeAngle',
] as const

/** The scale of a light's light pattern, in metres. */
export const lightPatternScaleOf = (light: SceneLight): readonly [number, number, number] =>
  light.lightPatternScale ?? LIGHT_PATTERN_DEFAULTS.scale
/** The distance, in metres, past which a light's light pattern has faded to its disabled brightness. */
export const lightPatternFadeOf = (light: SceneLight) =>
  light.lightPatternFadeDistance ?? LIGHT_PATTERN_DEFAULTS.fadeDistance
/** The brightness a light has where its light pattern is disabled or faded out. */
export const lightPatternDisabledOf = (light: SceneLight) =>
  light.lightPatternDisabledBrightness ?? LIGHT_PATTERN_DEFAULTS.disabledBrightness
/** The tangent of a rectangle's light pattern cone, 0 for none: the cone clamped to the limit. */
export const lightPatternConeTangentOf = (light: SceneLight) => {
  const degrees = light.lightPatternConeAngle ?? LIGHT_PATTERN_DEFAULTS.coneAngle
  return degrees > 0 ? Math.tan(Math.min(degrees, LIGHT_PATTERN_CONE_LIMIT) * DEG2RAD) : 0
}

export const bad = (id: string, what: string, value: unknown) =>
  new EngineError('INVALID_SCENE_LIGHT', `${id}: ${what}`, { value })

/** The scale, fade distance and disabled brightness of a light pattern, validated into `validated`
 *  where the light sets them. */
function validateLightPatternNumbers(light: SceneLight, validated: SceneLight) {
  const { id } = light
  const { lightPatternScale: scale } = light
  if (scale !== undefined) {
    if (
      !Array.isArray(scale) ||
      scale.length !== 3 ||
      !scale.every((s) => isFiniteNumber(s) && s > 0)
    )
      throw bad(id, 'lightPatternScale expects three numbers above 0', scale)
    validated.lightPatternScale = [scale[0], scale[1], scale[2]]
  }
  validateRuledNumber(light, validated, LIGHT_PATTERN_RULES.lightPatternFadeDistance)
  validateRuledNumber(light, validated, LIGHT_PATTERN_RULES.lightPatternDisabledBrightness)
}

/** The light pattern fields of a light, validated into `validated`: a material's id, and, only
 *  beside it, a scale of three numbers above 0, a fade distance above 0, a disabled brightness of at
 *  least 0 and, for a rectangle, a cone angle of at least 0 degrees. A field a light cannot use is
 *  refused, never accepted then ignored. */
export function validateLightPattern(light: SceneLight, validated: SceneLight) {
  const { id } = light
  if (light.lightPattern === undefined) {
    for (const field of FIELDS)
      if (light[field] !== undefined)
        throw bad(id, `${field} exists only beside a lightPattern`, light[field])
    return
  }
  if (typeof light.lightPattern !== 'string' || !light.lightPattern)
    throw bad(id, 'lightPattern expects a material id', light.lightPattern)
  validated.lightPattern = light.lightPattern
  validateLightPatternNumbers(light, validated)
  const cone = light.lightPatternConeAngle
  if (cone === undefined) return
  if (light.kind !== 'rect') throw bad(id, 'lightPatternConeAngle exists only for a rect', cone)
  validateRuledNumber(light, validated, LIGHT_PATTERN_RULES.lightPatternConeAngle)
}
