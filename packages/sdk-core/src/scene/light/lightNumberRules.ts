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
  rulesOf({
    shadowBias: numberSetting('shadowBias', DEFAULT_SHADOW_BIAS, [0, 4]),
    shadowSlopeBias: numberSetting('shadowSlopeBias', DEFAULT_SHADOW_BIAS, [0, 4]),
    shadowSharpen: numberSetting('shadowSharpen', 0, [0, 1]),
    hairDeepShadowLayerDistribution: numberSetting('hairDeepShadowLayerDistribution', 0.5, [0, 1]),
    diffuseShare: numberSetting('diffuseShare', 1, [0, 1]),
    specularShare: numberSetting('specularShare', 1, [0, 1]),
    inverseExposureBlend: numberSetting('inverseExposureBlend', 0, [0, 1]),
    maxDrawDistance: nonNegativeSetting('maxDrawDistance', 0),
    maxDistanceFadeRange: nonNegativeSetting('maxDistanceFadeRange', 0),
    fogScattering: nonNegativeSetting('fogScattering', 1),
    shadowResolutionScale: nonNegativeSetting('shadowResolutionScale', 1),
    radialExponent: positiveSetting('radialExponent', LIGHT_SETTINGS.radialExponent),
    forwardShadingPriority: countSetting('forwardShadingPriority', 0, 0),
    atmosphereSunIndex: integerSetting('atmosphereSunIndex', 0, [
      0,
      ATMOSPHERE_SUN_INDICES.length - 1,
    ]),
    angularRadius: below(
      'angularRadius',
      LIGHT_SETTINGS.sunAngularRadius,
      HALF_PI,
      'radians from 0 below π/2',
    ),
    softAngle: below('softAngle', 0, 180, 'degrees from 0 below 180'),
    innerConeAngle: below(
      'innerConeAngle',
      DEFAULT_INNER_CONE_ANGLE,
      HALF_PI,
      'radians from 0 below π/2',
    ),
    outerConeAngle: below(
      'outerConeAngle',
      DEFAULT_OUTER_CONE_ANGLE,
      HALF_PI,
      'radians above 0 below π/2',
      true,
    ),
    width: positiveSetting('width', RECT_SIDE),
    height: positiveSetting('height', RECT_SIDE),
  }))()
