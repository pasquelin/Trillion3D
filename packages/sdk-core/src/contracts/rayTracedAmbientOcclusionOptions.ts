import { CENTIMETRES_PER_METRE } from '../page/format.ts'
import {
  choiceSetting as choice,
  flagSetting as flag,
  gatedFlagSetting as gatedFlag,
  integerSetting as integer,
  INT32_MAX,
  numberSetting as number,
  type SettingValues,
  rulesOf,
} from './settingRules.ts'

/**
 * THE AMBIENT OCCLUSION'S THIRD METHOD, the ray-traced one (`packages/sdk-browser/src/modules/ambientOcclusion/rayTraced/`): each pixel casts rays over the
 * hemisphere of its surface's geometric normal, through the scene's triangles (the scene trace the lighting makes, `rayTracingFile`), and keeps the
 * share that arrive, every ray weighted by the cosine the shading normal gives it. It takes the place of the screen-space search wherever it is on
 * (a scene without triangles keeps the search), and what the lighting does with the texture (`ambientOcclusionMode`) is the same. Run-time settings,
 * as `./settingRules.ts` says, each the reference's, its lengths in metres:
 * - `rayTracedAmbientOcclusion` (`'auto'`): `'off'`, `'on'`, or `'auto'`, which follows `rayTracedAmbientOcclusionEnabled`
 *   (the console variable, -1 / 0 / 1);
 * - `rayTracedAmbientOcclusionAllowed` (on): the project's scalability switch; it reads off while `rayTracingEnable` is off;
 * - `rayTracedAmbientOcclusionEnabled` (off) with `rayTracedAmbientOcclusionPostProcessSamplesPerPixel` (1), `rayTracedAmbientOcclusionRadius`
 *   (2 m, to 100) and `rayTracedAmbientOcclusionIntensity` (1, 0 to 1): the post-process volume's four; an intensity of 0 draws none;
 * - `rayTracedAmbientOcclusionSamplesPerPixel` (-1): the rays a pixel casts; -1 leaves it to the post-process value;
 * - `rayTracedAmbientOcclusionTwoSidedGeometry` (off): the geometry occludes from both faces; off, back faces are passed;
 * - `rayTracedAmbientOcclusionMaterials` (off): the masked surfaces are cut by their mask; off, every triangle is opaque;
 * - `rayTracedAmbientOcclusionDenoiser` (on): the rays' occlusion and the distance of the nearest blocker they found are denoised (reconstruction, pre-convolutions, rejection
 *   pre-convolution, accumulation in time, optional convolution of the history) by the shadow denoiser's kernels run on this signal (the reference's `r.AmbientOcclusion.Denoiser`,
 *   its values 1 and 2 being one denoiser here); off keeps the raw rays;
 * - `rayTracedAmbientOcclusionDenoiserReconstructionSamples` (16, from 1 to 56): the most samples of the reconstruction;
 * - `rayTracedAmbientOcclusionDenoiserPreConvolution` (2, from 0 to 4): the pre-convolution passes after it;
 * - `rayTracedAmbientOcclusionDenoiserKernelSpreadFactor` (4, from 0 to 64): the spread of the first pre-convolution, in pixels, doubling with each;
 * - `rayTracedAmbientOcclusionDenoiserTemporalAccumulation` (on): the denoised occlusion is accumulated over the images;
 * - `rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples` (1, from 1 to 56): the samples of the convolution of the accumulated history; 1 runs none;
 * - `rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor` (7, from 0 to 64): the spread of that convolution, in pixels.
 */

/** The reference's centimetres: one metre of ours is this many. */
const CM = CENTIMETRES_PER_METRE

/** The values `rayTracedAmbientOcclusion` takes. */
const RAY_TRACED_AO_MODES = ['auto', 'off', 'on'] as const

/** The rules of the ray-traced occlusion, each with the reference's default. */
export const RAY_TRACED_AMBIENT_OCCLUSION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The ray-traced occlusion's switch (the reference's -1 / 0 / 1): 'off' never, 'on' always,
     *  'auto' (the default) where rayTracedAmbientOcclusionEnabled is on. Takes one of 'auto',
     *  'off', 'on'. @defaultValue "auto" */
    rayTracedAmbientOcclusion: choice('rayTracedAmbientOcclusion', 'auto', RAY_TRACED_AO_MODES),
    /** The scalability switch that lets the ray-traced occlusion be on at all; true by default, and
     *  off whatever it is while the project's rayTracing switch is off. @defaultValue true */
    rayTracedAmbientOcclusionAllowed: gatedFlag(
      'rayTracedAmbientOcclusionAllowed',
      true,
      'rayTracingEnable',
    ),
    /** The post-process volume's switch of the ray-traced occlusion, read where
     *  rayTracedAmbientOcclusion is 'auto'; false by default. @defaultValue false */
    rayTracedAmbientOcclusionEnabled: flag('rayTracedAmbientOcclusionEnabled', false),
    /** The rays a pixel casts for the ray-traced occlusion, from 0 (none: the pixel is unoccluded);
     *  -1 (the default) leaves it to rayTracedAmbientOcclusionPostProcessSamplesPerPixel. Takes a
     *  whole number from -1 to 2147483647. @defaultValue -1 */
    rayTracedAmbientOcclusionSamplesPerPixel: integer(
      'rayTracedAmbientOcclusionSamplesPerPixel',
      -1,
      [-1, INT32_MAX],
    ),
    /** The post-process volume's rays a pixel casts for the ray-traced occlusion, from 1; 1 by
     *  default. Takes a whole number from 1 to 65536. @defaultValue 1 */
    rayTracedAmbientOcclusionPostProcessSamplesPerPixel: integer(
      'rayTracedAmbientOcclusionPostProcessSamplesPerPixel',
      1,
      [1, 65536],
    ),
    /** The farthest, in metres, a ray of the ray-traced occlusion goes, from 0 to 100; 2 by
     *  default. Takes a number from 0 to 100. @defaultValue 2 */
    rayTracedAmbientOcclusionRadius: number('rayTracedAmbientOcclusionRadius', 200 / CM, [
      0,
      10000 / CM,
    ]),
    /** How much a blocked ray darkens, from 0 (the ray-traced occlusion is not drawn) to 1 (it
     *  blocks all); 1 by default. Takes a number from 0 to 1. @defaultValue 1 */
    rayTracedAmbientOcclusionIntensity: number('rayTracedAmbientOcclusionIntensity', 1, [0, 1]),
    /** Whether the geometry occludes the ray-traced occlusion from both of its faces; false by
     *  default, back faces are passed. @defaultValue false */
    rayTracedAmbientOcclusionTwoSidedGeometry: flag(
      'rayTracedAmbientOcclusionTwoSidedGeometry',
      false,
    ),
    /** Whether the ray-traced occlusion's rays cut the masked surfaces by their mask; false by
     *  default, every triangle is opaque to them. @defaultValue false */
    rayTracedAmbientOcclusionMaterials: flag('rayTracedAmbientOcclusionMaterials', false),
    /** Whether the ray-traced occlusion's result is denoised, from the occlusion and the distance
     *  of the nearest blocker its rays found: reconstruction, pre-convolutions, a rejection
     *  pre-convolution, accumulation over the images and an optional convolution of the history;
     *  true by default. @defaultValue true */
    rayTracedAmbientOcclusionDenoiser: flag('rayTracedAmbientOcclusionDenoiser', true),
    /** The most samples of the ray-traced occlusion denoiser's reconstruction, from 1 to 56; 16 by
     *  default. Takes a whole number from 1 to 56. @defaultValue 16 */
    rayTracedAmbientOcclusionDenoiserReconstructionSamples: integer(
      'rayTracedAmbientOcclusionDenoiserReconstructionSamples',
      16,
      [1, 56],
    ),
    /** The pre-convolution passes of the ray-traced occlusion denoiser after its reconstruction,
     *  from 0 to 4; 2 by default. Takes a whole number from 0 to 4. @defaultValue 2 */
    rayTracedAmbientOcclusionDenoiserPreConvolution: integer(
      'rayTracedAmbientOcclusionDenoiserPreConvolution',
      2,
      [0, 4],
    ),
    /** The spread, in pixels, of the first pre-convolution of the ray-traced occlusion denoiser,
     *  doubling with each pass, from 0 to 64; 4 by default. Takes a number from 0 to 64.
     *  @defaultValue 4 */
    rayTracedAmbientOcclusionDenoiserKernelSpreadFactor: number(
      'rayTracedAmbientOcclusionDenoiserKernelSpreadFactor',
      4,
      [0, 64],
    ),
    /** Whether the denoised ray-traced occlusion is accumulated over the images; true by default.
     *  @defaultValue true */
    rayTracedAmbientOcclusionDenoiserTemporalAccumulation: flag(
      'rayTracedAmbientOcclusionDenoiserTemporalAccumulation',
      true,
    ),
    /** The samples of the convolution of the ray-traced occlusion's accumulated history, from 1 to
     *  56; 1 (the default) runs none. Takes a whole number from 1 to 56. @defaultValue 1 */
    rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples: integer(
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples',
      1,
      [1, 56],
    ),
    /** The spread, in pixels, of the convolution of the ray-traced occlusion's accumulated history,
     *  from 0 to 64; 7 by default. Takes a number from 0 to 64. @defaultValue 7 */
    rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor: number(
      'rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor',
      7,
      [0, 64],
    ),
  }))()

/** The values of those settings, every one set. */
export type RayTracedAmbientOcclusionValues = SettingValues<
  typeof RAY_TRACED_AMBIENT_OCCLUSION_RULES
>

/** What the ray-traced occlusion's pass reads of the settings. */
export interface RayTracedAmbientOcclusionSettings {
  /** Whether the pass replaces the screen-space search: allowed, on (as the mode or the post-process value says) and an intensity above 0. */
  wanted: boolean
  /** The rays a pixel casts; 0 casts none and leaves the pixel unoccluded. */
  samples: number
  /** The farthest a ray goes, in metres. */
  radius: number
  /** The share of a ray's blocking that darkens, 0 to 1. */
  intensity: number
  twoSided: boolean
  materials: boolean
  /** The denoiser of the rays' result (`rayTracedAmbientOcclusionDenoiser…`): whether it runs, and its numbers. */
  denoiser: boolean
  reconstructionSamples: number
  preConvolution: number
  kernelSpread: number
  temporalAccumulation: boolean
  historyConvolutionSamples: number
  historyConvolutionSpread: number
}

/** The ray-traced occlusion's numbers from its resolved values, written into `into` (a new object by default): on where allowed and the mode says so (`'auto'`: the post-process
 *  switch), with an intensity above 0; the rays a pixel casts the setting's where it is not -1, else the post-process value. */
export function resolveRayTracedAmbientOcclusion(
  values: RayTracedAmbientOcclusionValues,
  into: RayTracedAmbientOcclusionSettings = {} as RayTracedAmbientOcclusionSettings,
): RayTracedAmbientOcclusionSettings {
  const mode = values.rayTracedAmbientOcclusion
  const on = mode === 'auto' ? values.rayTracedAmbientOcclusionEnabled : mode === 'on'
  into.wanted =
    values.rayTracedAmbientOcclusionAllowed && on && values.rayTracedAmbientOcclusionIntensity > 0
  into.samples =
    values.rayTracedAmbientOcclusionSamplesPerPixel >= 0
      ? values.rayTracedAmbientOcclusionSamplesPerPixel
      : values.rayTracedAmbientOcclusionPostProcessSamplesPerPixel
  into.radius = values.rayTracedAmbientOcclusionRadius
  into.intensity = values.rayTracedAmbientOcclusionIntensity
  into.twoSided = values.rayTracedAmbientOcclusionTwoSidedGeometry
  into.materials = values.rayTracedAmbientOcclusionMaterials
  into.denoiser = values.rayTracedAmbientOcclusionDenoiser
  into.reconstructionSamples = values.rayTracedAmbientOcclusionDenoiserReconstructionSamples
  into.preConvolution = values.rayTracedAmbientOcclusionDenoiserPreConvolution
  into.kernelSpread = values.rayTracedAmbientOcclusionDenoiserKernelSpreadFactor
  into.temporalAccumulation = values.rayTracedAmbientOcclusionDenoiserTemporalAccumulation
  into.historyConvolutionSamples = values.rayTracedAmbientOcclusionDenoiserHistoryConvolutionSamples
  into.historyConvolutionSpread =
    values.rayTracedAmbientOcclusionDenoiserHistoryConvolutionKernelSpreadFactor
  return into
}
