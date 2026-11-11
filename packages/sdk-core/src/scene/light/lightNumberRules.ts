/**
 * THE BOUNDS OF A LIGHT'S NUMBERS, declared beside their names as Unreal declares a light
 * component's `ClampMin` and `ClampMax` beside its property: one rule a number whose bounds are
 * fixed, read by the light's validation (`validateRuledNumber`, a number past its rule refused,
 * naming it) and published with the light's fields (`FIELD_RANGES.Light`, the LLM kit's
 * `OBJECT_DEFAULTS_SCHEMA.fields.Light`) — the one source of both. A group's own numbers are its
 * module's (`LIGHT_FUNCTION_RULES`, `BARN_DOOR_RULES`, `LIGHT_PROFILE_RULES`); a bound that depends
 * on another field (a source's radius under the light's range) stays its validator's.
 */
import {
  belowSetting as below,
  countSetting,
  integerSetting,
  nonNegativeSetting,
  numberSetting,
  positiveSetting,
  rulesOf,
  inUnit,
} from '../../contracts/settingRules.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { ATMOSPHERE_SUN_INDICES, LIGHT_SETTINGS } from './contracts.ts'
import {
  DEFAULT_INNER_CONE_ANGLE,
  DEFAULT_OUTER_CONE_ANGLE,
  DEFAULT_SHADOW_BIAS,
} from './fields.ts'

/** A rectangle's side, in metres, when it names none: 64 cm. */
const RECT_SIDE = 0.64

/** The rules of a light's numbers whose bounds are fixed, by field. */
export const LIGHT_NUMBER_RULES = /* @__PURE__ */ (() =>
  rulesOf([
    numberSetting('shadowBias', DEFAULT_SHADOW_BIAS, [0, 4]),
    numberSetting('shadowSlopeBias', DEFAULT_SHADOW_BIAS, [0, 4]),
    numberSetting('shadowSharpen', 0, [0, 1]),
    numberSetting('hairDeepShadowLayerDistribution', 0.5, [0, 1]),
    numberSetting('diffuseShare', 1, [0, 1]),
    numberSetting('specularShare', 1, [0, 1]),
    numberSetting('inverseExposureBlend', 0, [0, 1]),
    nonNegativeSetting('maxDrawDistance', 0),
    nonNegativeSetting('maxDistanceFadeRange', 0),
    nonNegativeSetting('fogScattering', 1),
    nonNegativeSetting('shadowResolutionScale', 1),
    positiveSetting('radialExponent', LIGHT_SETTINGS.radialExponent),
    countSetting('forwardShadingPriority', 0, 0),
    integerSetting('atmosphereSunIndex', 0, [0, ATMOSPHERE_SUN_INDICES.length - 1]),
    inUnit(
      below('angularRadius', LIGHT_SETTINGS.sunAngularRadius, HALF_PI, 'radians from 0 below π/2'),
      'radians',
    ),
    inUnit(below('softAngle', 0, 180, 'degrees from 0 below 180'), 'degrees'),
    inUnit(
      below('innerConeAngle', DEFAULT_INNER_CONE_ANGLE, HALF_PI, 'radians from 0 below π/2'),
      'radians',
    ),
    inUnit(
      below('outerConeAngle', DEFAULT_OUTER_CONE_ANGLE, HALF_PI, 'radians above 0 below π/2', true),
      'radians',
    ),
    positiveSetting('width', RECT_SIDE),
    positiveSetting('height', RECT_SIDE),
  ]))()
