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

/** The rules of a light's numbers whose bounds are fixed, by field.
 *  @unpublished innerConeAngle, outerConeAngle: a light takes its cones as it records them, by the
 *  rules the kit publishes for Light (`../../world/fields/fieldRanges.ts`, `LIGHT_OWN`: the outer
 *  any angle above 0, the inner held from 0 to it); these two are the scene light's checks alone. */
export const LIGHT_NUMBER_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The factor on the constant depth bias of the light's classic shadow (`shadowVirtualEnable`
     *  off), from 0 to 4 (`SceneLight.shadowBias`): more pushes the shadow off its casters, against
     *  a surface shadowing itself; the virtual shadow maps place their own. Takes a number from 0
     *  to 4. @defaultValue 0.5 */
    shadowBias: numberSetting('shadowBias', DEFAULT_SHADOW_BIAS, [0, 4]),
    /** The factor on the slope depth bias of the light's classic shadow, from 0 to 4
     *  (`SceneLight.shadowSlopeBias`): the bias a surface grazing the light takes. Takes a number
     *  from 0 to 4. @defaultValue 0.5 */
    shadowSlopeBias: numberSetting('shadowSlopeBias', DEFAULT_SHADOW_BIAS, [0, 4]),
    /** How much the filter of the light's classic shadow is sharpened, from 0 to 1
     *  (`SceneLight.shadowSharpen`): its penumbra is narrowed around its middle, eight times at 1;
     *  0 leaves it as filtered. Takes a number from 0 to 1. @defaultValue 0 */
    shadowSharpen: numberSetting('shadowSharpen', 0, [0, 1]),
    /** How the four layers of the light's hair deep shadow are spread, from 0 (evenly) to 1 (near
     *  the front) (`SceneLight.hairDeepShadowLayerDistribution`); 0.5 by default. Takes a number
     *  from 0 to 1. @defaultValue 0.5 */
    hairDeepShadowLayerDistribution: numberSetting('hairDeepShadowLayerDistribution', 0.5, [0, 1]),
    /** The share of its diffuse light the light gives, from 0 to 1; 1. Takes a number from 0 to 1.
     *  @defaultValue 1 */
    diffuseShare: numberSetting('diffuseShare', 1, [0, 1]),
    /** The share of its specular light the light gives, from 0 to 1; 1. Takes a number from 0 to 1.
     *  @defaultValue 1 */
    specularShare: numberSetting('specularShare', 1, [0, 1]),
    /** Point, spot and rect only: how much the light's strength is divided by the image's exposure,
     *  from 0 to 1; 0, the light keeps its strength whatever the exposure
     *  (`SceneLight.inverseExposureBlend`). Takes a number from 0 to 1. @defaultValue 0 */
    inverseExposureBlend: numberSetting('inverseExposureBlend', 0, [0, 1]),
    /** Point, spot and rect only: the distance from a perspective view, in metres, past which the
     *  light is left out of the image, its lighting and its shadow (`SceneLight.maxDrawDistance`);
     *  0, the default, no limit. Takes a finite number of at least 0. @defaultValue 0 */
    maxDrawDistance: nonNegativeSetting('maxDrawDistance', 0),
    /** Point, spot and rect only, beside a `maxDrawDistance`: the distance, in metres, before it
     *  over which the light and its shadow fade out as the view nears it
     *  (`SceneLight.maxDistanceFadeRange`); 0 cuts the light whole at its draw distance. Takes a
     *  finite number of at least 0. @defaultValue 0 */
    maxDistanceFadeRange: nonNegativeSetting('maxDistanceFadeRange', 0),
    /** How much of the light the volumetric fog and the clouds scatter: 0 leaves it out of both; 1.
     *  Takes a finite number of at least 0. @defaultValue 1 */
    fogScattering: nonNegativeSetting('fogScattering', 1),
    /** The factor on the resolution a point, spot or rectangle light's shadow is given
     *  (`SceneLight.shadowResolutionScale`); 1 by default, 0 takes the shadow away. Takes a finite
     *  number of at least 0. @defaultValue 1 */
    shadowResolutionScale: nonNegativeSetting('shadowResolutionScale', 1),
    /** The exponent of a point or spot light's fall-off where `inverseSquared` is off; 8. Takes a
     *  finite number above 0. @defaultValue 8 */
    radialExponent: positiveSetting('radialExponent', LIGHT_SETTINGS.radialExponent),
    /** Directional only: the light's priority for the one directional light the forward readers
     *  take — the translucent surfaces' cloud shade, the volumetric fog
     *  (`SceneLight.forwardShadingPriority`): a whole number of at least 0, the highest chosen,
     *  equals going to the brightest; 0 by default. Takes a whole number of at least 0.
     *  @defaultValue 0 */
    forwardShadingPriority: countSetting('forwardShadingPriority', 0, 0),
    /** Which of the atmosphere's two lights this directional light may be, 0 or 1 (a sun and a
     *  moon, or two suns): of the lights that may be one, the brightest is held for each index; 0
     *  by default. Takes a whole number from 0 to 1. @defaultValue 0 */
    atmosphereSunIndex: integerSetting('atmosphereSunIndex', 0, [
      0,
      ATMOSPHERE_SUN_INDICES.length - 1,
    ]),
    /** Angular radius of a directional light's disk, in radians: its soft shadow's size; 0 gives
     *  hard shadows. Takes radians from 0 below π/2. @defaultValue 0.004674864401466811 */
    angularRadius: below(
      'angularRadius',
      LIGHT_SETTINGS.sunAngularRadius,
      HALF_PI,
      'radians from 0 below π/2',
    ),
    /** Directional only: the soft angle of the source's disk, in degrees from 0 up to 180
     *  (`SceneLight.softAngle`); 0 by default. Takes degrees from 0 below 180. @defaultValue 0 */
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
    /** Width of a rectangle light, in metres; 0.64 by default. Takes a finite number above 0.
     *  @defaultValue 0.64 */
    width: positiveSetting('width', RECT_SIDE),
    /** Height of a rectangle light, in metres; 0.64 by default. Takes a finite number above 0.
     *  @defaultValue 0.64 */
    height: positiveSetting('height', RECT_SIDE),
  }))()
