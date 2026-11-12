import { clamp } from '../../../math/src/scalar/reals.ts'
import type { CastRayTracedShadow } from './rayTracedShadowOptions.ts'
import {
  atLeast,
  flagSetting as flag,
  gatedFlagSetting as gatedFlag,
  integerSetting as integer,
  INT32_MAX,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
} from './settingRules.ts'

/**
 * THE VIEW'S SETTINGS OF THE RAY-TRACED SKY LIGHT (`packages/sdk-browser/src/lighting/skyLightTraced/`): the sky light's diffuse light found by casting rays from each
 * pixel through the scene's triangles toward the sky, drawn by the importance table of the sky (the same table the path tracer samples), instead of reading the nine
 * harmonics of the capture. It is listed with the shadow settings (`./shadowOptions.ts`); run-time settings, as `./settingRules.ts` says, the quality levels write none
 * of them. Each default is the reference's, so the sky light stays the harmonics' until a view or a sky light asks for the rays.
 *
 * - `rayTracedSkyLight` (off): the sky lights that follow the view (`castRayTracedShadow` `'useProjectSetting'`, the default of a sky light) are lit by rays;
 * - `rayTracedSkyLightAllowed` (on): the project's switch; it reads off while `rayTracingEnable` is off, which no sky light gets round;
 * - `rayTracedSkyLightSamplesPerPixel` (-1): the rays a pixel casts; -1 leaves it to the sky light (`samplesPerPixel`, 4, and never fewer than 2);
 * - `rayTracedSkyLightMaxRayDistance` (10 000 000 cm): the longest a ray goes;
 * - `rayTracedSkyLightMaxShadowThickness` (1000 cm): how far from a hair pixel the ray that measures the thickness of the shadow starts;
 * - `rayTracedSkyLightDenoiser` (on): the rays' light is denoised (reconstruction, pre-convolution, accumulation in time); off keeps the raw rays;
 * - `rayTracedSkyLightDenoiserReconstructionSamples` (16, from 1 to 56), `rayTracedSkyLightDenoiserPreConvolution` (1, from 0 to 4),
 *   `rayTracedSkyLightDenoiserTemporalAccumulation` (on): the denoiser's reconstruction samples, pre-convolutions and accumulation over the images;
 * - `rayTracedSkyLightDenoiserHistoryConvolutionSamples` (1, from 1 to 56), `rayTracedSkyLightDenoiserHistoryConvolutionKernelSpreadFactor` (3, from 0 to 64): the samples and the spread, in
 *   pixels, of the convolution of the accumulated history; 1 sample runs none;
 * - `rayTracedSkyLightTwoSidedGeometry` (on): the geometry occludes from both faces; off, back faces are passed;
 * - `rayTracedSkyLightMaterials` (on): the masked surfaces are cut by their mask; off, every triangle is opaque;
 * - `rayTracedSkyLightDecoupleSampleGeneration` (on): the rays' directions are drawn once in a table of 256 by 256 pixels, repeated over the image, by a pass of
 *   their own; off, each pixel draws its own (the cosine lobe about its normal);
 * - `rayTracedSkyLightHairVoxel` (on): the hair strands' voxels take part in the occlusion of a surface by hair;
 * - `rayTracedSkyLightHairOcclusionThreshold` (1): the hair count the strands' voxels must hold along a ray before it counts as blocked (from 0; at 0 the march never stops early, so the strands never block a ray, as the reference's traversal does: its stop test is `CountThreshold != 0 && count > CountThreshold`, `HairStrandsVoxelPageTraversal.ush:103`);
 * - `rayTracedSkyLightScreenPercentage` (100): the share of the image's resolution the rays are cast at, held from 25 to 100 and made a whole division of the image (50 casts at half
 *   the resolution), only where the denoiser is on.
 */
export const RAY_TRACED_SKY_LIGHT_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the sky lights that follow the view (castRayTracedShadow 'useProjectSetting', a sky
     *  light's default) are lit by rays cast through the scene's triangles toward the sky instead
     *  of the capture's harmonics (false, the default). @defaultValue false */
    rayTracedSkyLight: flag('rayTracedSkyLight', false),
    /** The project's switch for the ray-traced sky light (true, the default); it reads false while
     *  rayTracingEnable is false. @defaultValue true */
    rayTracedSkyLightAllowed: gatedFlag('rayTracedSkyLightAllowed', true, 'rayTracingEnable'),
    /** The rays a pixel casts to the sky (-1, the default, leaves it to the sky light's
     *  samplesPerPixel, 4 by default and never fewer than 2). Takes a whole number from -1 to
     *  2147483647. @defaultValue -1 */
    rayTracedSkyLightSamplesPerPixel: integer('rayTracedSkyLightSamplesPerPixel', -1, [
      -1,
      INT32_MAX,
    ]),
    /** The longest a sky ray goes, in centimetres (10000000 by default). Takes a finite number of
     *  at least 0. @defaultValue 10000000 */
    rayTracedSkyLightMaxRayDistance: nonNegative('rayTracedSkyLightMaxRayDistance', 1.0e7),
    /** How far from a hair pixel, in centimetres (1000 by default), the ray that measures the
     *  thickness of its shadow starts. Takes a finite number of at least 0. @defaultValue 1000 */
    rayTracedSkyLightMaxShadowThickness: nonNegative('rayTracedSkyLightMaxShadowThickness', 1.0e3),
    /** Whether the rays' sky light is denoised (true, the default): reconstructed, pre-convolved
     *  and accumulated over the images. @defaultValue true */
    rayTracedSkyLightDenoiser: flag('rayTracedSkyLightDenoiser', true),
    /** The most samples of the sky light denoiser's reconstruction (16 by default, from 1 to 56).
     *  Takes a whole number from 1 to 56. @defaultValue 16 */
    rayTracedSkyLightDenoiserReconstructionSamples: integer(
      'rayTracedSkyLightDenoiserReconstructionSamples',
      16,
      [1, 56],
    ),
    /** The pre-convolution passes of the sky light denoiser after the reconstruction (1 by default,
     *  from 0 to 4). Takes a whole number from 0 to 4. @defaultValue 1 */
    rayTracedSkyLightDenoiserPreConvolution: integer(
      'rayTracedSkyLightDenoiserPreConvolution',
      1,
      [0, 4],
    ),
    /** Whether the sky light denoiser accumulates the light over the images (true, the default).
     *  @defaultValue true */
    rayTracedSkyLightDenoiserTemporalAccumulation: flag(
      'rayTracedSkyLightDenoiserTemporalAccumulation',
      true,
    ),
    /** The samples of the convolution of the sky light denoiser's accumulated history (1 by
     *  default, from 1 to 56); 1 runs none. Takes a whole number from 1 to 56. @defaultValue 1 */
    rayTracedSkyLightDenoiserHistoryConvolutionSamples: integer(
      'rayTracedSkyLightDenoiserHistoryConvolutionSamples',
      1,
      [1, 56],
    ),
    /** The spread, in pixels, of the sky light denoiser's history convolution (3 by default, from 0
     *  to 64). Takes a number from 0 to 64. @defaultValue 3 */
    rayTracedSkyLightDenoiserHistoryConvolutionKernelSpreadFactor: number(
      'rayTracedSkyLightDenoiserHistoryConvolutionKernelSpreadFactor',
      3,
      [0, 64],
    ),
    /** Whether geometry occludes the sky from both faces (true, the default); false passes back
     *  faces. @defaultValue true */
    rayTracedSkyLightTwoSidedGeometry: flag('rayTracedSkyLightTwoSidedGeometry', true),
    /** Whether the masked surfaces cut the sky rays by their mask (true, the default); false makes
     *  every triangle opaque. @defaultValue true */
    rayTracedSkyLightMaterials: flag('rayTracedSkyLightMaterials', true),
    /** Whether the rays' directions are drawn once in a table of 256 by 256 pixels by a pass of
     *  their own, repeated over the image (true, the default); false lets each pixel draw its own.
     *  @defaultValue true */
    rayTracedSkyLightDecoupleSampleGeneration: flag(
      'rayTracedSkyLightDecoupleSampleGeneration',
      true,
    ),
    /** Whether the hair strands' voxels take part in the sky occlusion of a surface by hair (true,
     *  the default). @defaultValue true */
    rayTracedSkyLightHairVoxel: flag('rayTracedSkyLightHairVoxel', true),
    /** The hair count the strands' voxels must hold along a sky ray before the ray counts as
     *  blocked (1 by default, from 0; at 0 the strands never block a ray, as the reference). Takes
     *  a finite number of at least 0. @defaultValue 1 */
    rayTracedSkyLightHairOcclusionThreshold: nonNegative(
      'rayTracedSkyLightHairOcclusionThreshold',
      1,
    ),
    /** The share of the image's resolution the sky rays are cast at, in percent (100 by default,
     *  used from 25 to 100, a value outside is clamped to it, and made a whole division of the
     *  image), only where the denoiser is on. Takes a number of at least 0. @defaultValue 100 */
    rayTracedSkyLightScreenPercentage: number('rayTracedSkyLightScreenPercentage', 100, atLeast(0)),
  }))()

/** The ray-traced sky light's view settings, by field. */
export type RayTracedSkyLightField = keyof typeof RAY_TRACED_SKY_LIGHT_RULES

/** The values of the settings above the traced sky light reads. */
export interface RayTracedSkyLightSettings {
  rayTracedSkyLight: boolean
  rayTracedSkyLightAllowed: boolean
  rayTracedSkyLightSamplesPerPixel: number
  rayTracedSkyLightMaxRayDistance: number
  rayTracedSkyLightMaxShadowThickness: number
  rayTracedSkyLightDenoiser: boolean
  rayTracedSkyLightDenoiserReconstructionSamples: number
  rayTracedSkyLightDenoiserPreConvolution: number
  rayTracedSkyLightDenoiserTemporalAccumulation: boolean
  rayTracedSkyLightDenoiserHistoryConvolutionSamples: number
  rayTracedSkyLightDenoiserHistoryConvolutionKernelSpreadFactor: number
  rayTracedSkyLightTwoSidedGeometry: boolean
  rayTracedSkyLightMaterials: boolean
  rayTracedSkyLightDecoupleSampleGeneration: boolean
  rayTracedSkyLightHairVoxel: boolean
  rayTracedSkyLightHairOcclusionThreshold: number
  rayTracedSkyLightScreenPercentage: number
}

/** What the sky light itself asks of the rays (`SKY_LIGHT_RULES`): its choice, its samples a pixel and whether its light goes through the surfaces that let it. */
export interface SkyLightRayAsk {
  castRayTracedShadow: CastRayTracedShadow
  samplesPerPixel: number
  transmission: boolean
}

/** The rays a pixel casts: the view's setting where it is not -1, else the sky light's own, never fewer than 2 (one ray a pixel denoises badly). */
export const skyLightRayCount = (view: RayTracedSkyLightSettings, light: SkyLightRayAsk) =>
  view.rayTracedSkyLightSamplesPerPixel >= 0
    ? view.rayTracedSkyLightSamplesPerPixel
    : Math.max(light.samplesPerPixel, 2)

/** Whether the sky light is lit by rays: the project allows it, the sky light asks (`'enabled'`, or `'useProjectSetting'` where the view's `rayTracedSkyLight` is on) and a ray a pixel is cast at least. */
export const skyLightTracedOn = (view: RayTracedSkyLightSettings, light: SkyLightRayAsk) =>
  view.rayTracedSkyLightAllowed &&
  (light.castRayTracedShadow === 'enabled' ||
    (light.castRayTracedShadow === 'useProjectSetting' && view.rayTracedSkyLight)) &&
  skyLightRayCount(view, light) > 0

/** The whole division of the image the rays are cast at: the screen percentage held from 25 to 100 and its reciprocal cut to a whole number, 1 where the denoiser is off. */
export const skyLightUpscale = (view: RayTracedSkyLightSettings) =>
  view.rayTracedSkyLightDenoiser
    ? Math.trunc(1 / clamp(view.rayTracedSkyLightScreenPercentage / 100, 0.25, 1))
    : 1
