import {
  ANY_NUMBER,
  flagSetting as flag,
  integerSetting as integer,
  numberSetting as number,
  rulesOf,
} from '../../contracts/settingRules.ts'
import { INT32, INT32_FROM_ZERO } from './qualityRanges.ts'

/** The light shafts' settings by field: `lightShafts` (on), whether the sun and the lamps that ask
 *  for them draw shafts through the air and the clouds' edges, and `lightShaftDownsample` (2), from
 *  1 to 8: the factor the shafts are computed at under the view's size;
 *  `lightShaftTemporalFilter` (on): the shafts are filtered over the images;
 *  `lightShaftSmoothPasses` (3), a whole number from 0: the radial blur passes;
 *  `lightShaftFirstStepDistance` (0.1): the fraction of the distance to the light the first pass
 *  blurs over. */
export const IMAGE_EFFECTS_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the sun and the lamps that ask for them draw light shafts. @defaultValue true */
    lightShafts: flag('lightShafts', true),
    /** Factor the light shafts are computed at under the view size, a whole number from 1 to 8.
     *  Takes a whole number from 1 to 8. @defaultValue 2 */
    lightShaftDownsample: integer('lightShaftDownsample', 2, [1, 8]),
    /** Whether the light shafts are filtered over the images. @defaultValue true */
    lightShaftTemporalFilter: flag('lightShaftTemporalFilter', true),
    /** Radial blur passes of the light shafts, a whole number from 0. Takes a whole number from 0
     *  to 2147483647. @defaultValue 3 */
    lightShaftSmoothPasses: integer('lightShaftSmoothPasses', 3, INT32_FROM_ZERO),
    /** Fraction of the distance to the light that the first radial blur pass blurs over.
     *  @defaultValue 0.1 */
    lightShaftFirstStepDistance: number('lightShaftFirstStepDistance', 0.1, ANY_NUMBER),
  }))()

/** The sky light's settings by field: `skyLightRealTimeCapture` (on), whether the platform allows
 *  the sky light's real-time capture at all; `skyLightTimeSlicing` (on), whether the sky light's capture
 *  and its convolutions are spread over several images; `skyLightFacesPerFrame` (2), from 1 to 6:
 *  the cube faces the clouds are drawn in per image when it is, more being a lag fewer;
 *  `skyLightCloudDivider` (2), from 1 to 8: the factor the clouds' size is divided by in that capture;
 *  `skyLightIntensityScale` (1): the factor on the sky light's intensity, to keep the
 *  contrast of a level that draws less occlusion; `skyLightShadowFromOpaque` (off): opaque meshes
 *  shadow the sky and the clouds from the sun in the capture;
 *  `skyLightAlwaysClear` (off): the capture's colour is cleared to black before the sky is drawn;
 *  `skyLightDepthBuffer` (on): the capture's sky meshes are drawn with a depth buffer, so that they cover each other correctly and the
 *  height fog is laid at their distance, not along an endless ray;
 *  `skyLightResolutionOverride` (0): a side, in texels, of at least 16, that replaces the sky
 *  light's own in its real-time capture only, a lower value leaving it; `skyLightCubemapSizeLimit` (-1): above 0, the largest
 *  side the sky light's cube may have; `skyLightCaptureSupersample` (1), from 1 to 8: the factor
 *  the faces of a captured scene are drawn larger by than the cube's side, then averaged down;
 *  `skyLightCaptureDetailDistanceScale` (1): the factor the detail of a captured scene is asked at,
 *  a value of zero or less being 1. */
export const INDIRECT_LIGHT_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the platform allows the sky light's real-time capture at all. @defaultValue true */
    skyLightRealTimeCapture: flag('skyLightRealTimeCapture', true),
    /** Whether the sky light's capture and convolutions are spread over several images to lower the
     *  cost of each. @defaultValue true */
    skyLightTimeSlicing: flag('skyLightTimeSlicing', true),
    /** Cube faces whose clouds are drawn per image when the capture is time sliced, a whole number
     *  from 1 to 6: more is less lag between faces when the sun moves fast. Takes a whole number
     *  from 1 to 6. @defaultValue 2 */
    skyLightFacesPerFrame: integer('skyLightFacesPerFrame', 2, [1, 6]),
    /** Factor the clouds' size is divided by in the sky light's capture, a whole number from 1 to
     *  8. Takes a whole number from 1 to 8. @defaultValue 2 */
    skyLightCloudDivider: integer('skyLightCloudDivider', 2, [1, 8]),
    /** Factor on the sky light's intensity: it keeps the contrast of a level that draws less
     *  occlusion. @defaultValue 1 */
    skyLightIntensityScale: number('skyLightIntensityScale', 1, ANY_NUMBER),
    /** Whether opaque meshes shadow the sky and the clouds from the sun in the sky light's capture.
     *  @defaultValue false */
    skyLightShadowFromOpaque: flag('skyLightShadowFromOpaque', false),
    /** Whether the sky light's capture is cleared to black before the sky is drawn. @defaultValue
     *  false */
    skyLightAlwaysClear: flag('skyLightAlwaysClear', false),
    /** Whether the sky meshes of the sky light's real-time capture are drawn with a depth buffer,
     *  so that they cover each other correctly and the height fog is laid at their distance; off,
     *  the fog is laid along an endless ray. @defaultValue true */
    skyLightDepthBuffer: flag('skyLightDepthBuffer', true),
    /** Side in texels of the sky light's real-time capture, from 16, in place of the sky light's
     *  own; a lower value leaves its own. Takes a whole number from -2147483648 to 2147483647.
     *  @defaultValue 0 */
    skyLightResolutionOverride: integer('skyLightResolutionOverride', 0, INT32),
    /** Largest side in texels of the sky light's cube when above 0; below that the sky light's own
     *  side is kept. Takes a whole number from -2147483648 to 2147483647. @defaultValue -1 */
    skyLightCubemapSizeLimit: integer('skyLightCubemapSizeLimit', -1, INT32),
    /** Factor the faces of the sky light's captured scene are drawn larger by than the cube's side
     *  and averaged down, a whole number from 1 to 8. Takes a whole number from 1 to 8.
     *  @defaultValue 1 */
    skyLightCaptureSupersample: integer('skyLightCaptureSupersample', 1, [1, 8]),
    /** Factor the detail of the sky light's captured scene is asked at: above 1 draws finer
     *  geometry in its faces; zero or less is 1. @defaultValue 1 */
    skyLightCaptureDetailDistanceScale: number('skyLightCaptureDetailDistanceScale', 1, ANY_NUMBER),
  }))()
