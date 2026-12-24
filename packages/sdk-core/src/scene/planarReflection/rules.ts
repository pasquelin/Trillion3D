import { ANY_NUMBER, atLeast, numberSetting, rulesOf } from '../../contracts/settingRules.ts'

/** The settings of a planar reflection that are numbers, each with its default and the range it is held to: what `resolvePlanarReflection` reads, and
 *  what the published schema says of them (`PlanarReflectionSettings`). */
export const PLANAR_REFLECTION_RULES = /* @__PURE__ */ rulesOf({
  /** How far along the mirrored reflection direction the image is read, metres, 0 or more (held to
   *  it); 5 by default: the larger, the more the surface's normal distorts the image. Takes a
   *  number of at least 0. @defaultValue 5 */
  normalDistortionStrength: numberSetting('normalDistortionStrength', 5, atLeast(0)),
  /** The roughness the image is blurred with to hide its low resolution, from 0 to 0.04 (held to
   *  it); 0.01 by default. Takes a number from 0 to 0.04. @defaultValue 0.01 */
  prefilterRoughness: numberSetting('prefilterRoughness', 0.01, [0, 0.04]),
  /** The distance of the reflected surface, metres, at which the blur reaches the prefilter
   *  roughness; 100 by default. @defaultValue 100 */
  prefilterRoughnessDistance: numberSetting('prefilterRoughnessDistance', 100, ANY_NUMBER),
  /** The size of the image as a percentage of the main view's, from 25 to 100 (held to it); 50 by
   *  default. Takes a number from 25 to 100. @defaultValue 50 */
  screenPercentage: numberSetting('screenPercentage', 50, [25, 100]),
  /** The field the image is drawn with beyond the main view's, degrees, 0 or more (held to it); 0
   *  by default. Takes a number of at least 0. @defaultValue 0 */
  extraFov: numberSetting('extraFov', 0, atLeast(0)),
  /** The distance from the plane, metres, at which a surface starts to fade out its reflection, 0
   *  or more (held to it); 0.6 by default. Takes a number of at least 0. @defaultValue 0.6 */
  distanceFromPlaneFadeoutStart: numberSetting('distanceFromPlaneFadeoutStart', 0.6, atLeast(0)),
  /** The distance from the plane, metres, at which a surface's reflection has faded out, 0 or more
   *  (held to it); 1 by default. Takes a number of at least 0. @defaultValue 1 */
  distanceFromPlaneFadeoutEnd: numberSetting('distanceFromPlaneFadeoutEnd', 1, atLeast(0)),
  /** The angle between a surface's normal and the plane's, degrees, from 0.1 to 89.9 (held to it),
   *  at which its reflection starts to fade out; 20 by default. Takes a number from 0.1 to 89.9.
   *  @defaultValue 20 */
  angleFromPlaneFadeStart: numberSetting('angleFromPlaneFadeStart', 20, [0.1, 89.9]),
  /** The angle between a surface's normal and the plane's, degrees, from 0.1 to 89.9 (held to it),
   *  at which its reflection has faded out; 30 by default. Takes a number from 0.1 to 89.9.
   *  @defaultValue 30 */
  angleFromPlaneFadeEnd: numberSetting('angleFromPlaneFadeEnd', 30, [0.1, 89.9]),
})
