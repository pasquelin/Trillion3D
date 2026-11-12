import {
  flagSetting as flag,
  integerSetting as integer,
  INT32_MAX,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  type SettingValues,
} from './settingRules.ts'

/**
 * THE VIEW'S SETTINGS OF THE RAY-TRACED SHADOWS: a light's shadow found by casting a ray from each pixel to a point of the light
 * through the scene's triangles (`packages/sdk-browser/src/lighting/shadows/rayTraced/`) instead of reading the shadow maps. The scene's triangles come
 * from the ray-tracing file (`rayTracingFile`); a scene without them keeps every light's shadow maps.
 * Run-time settings, as `./settingRules.ts` says; the quality levels write none of them.
 *
 * - `rayTracedShadows` (off): the lights that follow the view's setting (`castRayTracedShadow` `'useProjectSetting'`, the default of a
 *   light) cast their shadow by rays;
 * - `rayTracedShadowsDirectionalLights`, `rayTracedShadowsPointLights`, `rayTracedShadowsSpotLights`, `rayTracedShadowsRectLights` (all
 *   on): which kinds of light cast ray-traced shadows at all, whatever a light or `rayTracedShadows` ask;
 * - `rayTracedShadowsSamplesPerPixel` (-1): the rays a pixel casts to each light; -1 leaves it to the light
 *   (`rayTracedShadowSamplesPerPixel`, 1 by default);
 * - `rayTracedShadowsNormalBias` (0.1 cm, at least 0.01): the most the ray's start is moved along the surface's normal, to leave the
 *   triangle it starts on;
 * - `rayTracedShadowsAvoidSelfIntersectionTraceDistance` (1 cm): the length of the first, short ray that leaves the pixel's own surface
 *   behind (it culls back faces); 0 casts no such ray;
 * - `rayTracedShadowsTwoSidedGeometry` (on): the geometry casts from both faces; off, back faces are passed;
 * - `rayTracedShadowsAcceptFirstHit` (on): a shadow ray ends at the first primitive it meets, not the nearest;
 * - `rayTracedShadowsLODTransitionStart` (4000 cm) and `rayTracedShadowsLODTransitionEnd` (5000 cm): the distance from the eye, in
 *   centimetres, where the shadow of a subsurface or hair pixel starts to take the light's transmission through it in place of its occlusion,
 *   and where it takes only that;
 * - `rayTracedShadowsDirectionalLightTraceDistance` (10000 cm, from 1000 to 1000000): how far from a pixel a directional light's ray goes
 *   back toward it, to measure the thickness of a subsurface or hair pixel;
 * - `rayTracedShadowsDenoiser` (on): a light with a size has its ray-traced shadow denoised, the penumbra found from the distance to
 *   the nearest occluder (the shadow denoiser: reconstruction, pre-convolution, temporal accumulation); off keeps the raw rays;
 * - `rayTracedShadowsDenoiserReconstructionSamples` (8, from 1 to 56): the most samples of the denoiser's reconstruction;
 * - `rayTracedShadowsDenoiserPreConvolution` (1, from 0 to 4): the pre-convolution passes after the reconstruction;
 * - `rayTracedShadowsDenoiserTemporalAccumulation` (on): the denoised shadow is accumulated over the images;
 * - `rayTracedShadowsDenoiserHistoryConvolutionSamples` (1, from 1 to 56): the samples of the convolution of the accumulated history; 1 runs none.
 */
export const RAY_TRACED_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the lights that follow the view's setting (castRayTracedShadow 'useProjectSetting',
     *  a light's default) cast their shadow by rays cast through the scene's triangles instead of
     *  the shadow maps (false, the default). @defaultValue false */
    rayTracedShadows: flag('rayTracedShadows', false),
    /** Whether directional lights may cast ray-traced shadows (true, the default), whatever they or
     *  rayTracedShadows ask. @defaultValue true */
    rayTracedShadowsDirectionalLights: flag('rayTracedShadowsDirectionalLights', true),
    /** Whether point lights may cast ray-traced shadows (true, the default), whatever they or
     *  rayTracedShadows ask. @defaultValue true */
    rayTracedShadowsPointLights: flag('rayTracedShadowsPointLights', true),
    /** Whether spot lights may cast ray-traced shadows (true, the default), whatever they or
     *  rayTracedShadows ask. @defaultValue true */
    rayTracedShadowsSpotLights: flag('rayTracedShadowsSpotLights', true),
    /** Whether rect lights may cast ray-traced shadows (true, the default), whatever they or
     *  rayTracedShadows ask. @defaultValue true */
    rayTracedShadowsRectLights: flag('rayTracedShadowsRectLights', true),
    /** The rays a pixel casts to each light (-1, the default, leaves it to the light's
     *  rayTracedShadowSamplesPerPixel, 1 by default). Takes a whole number from -1 to 2147483647.
     *  @defaultValue -1 */
    rayTracedShadowsSamplesPerPixel: integer('rayTracedShadowsSamplesPerPixel', -1, [
      -1,
      INT32_MAX,
    ]),
    /** The most, in centimetres (0.1 by default, at least 0.01), a shadow ray's start is moved
     *  along the surface normal to leave the triangle it starts on. Takes a finite number of at
     *  least 0. @defaultValue 0.1 */
    rayTracedShadowsNormalBias: nonNegative('rayTracedShadowsNormalBias', 0.1),
    /** The length, in centimetres (1 by default), of the short first ray that leaves the pixel's
     *  own surface behind, culling back faces; 0 casts no such ray. Takes a finite number of at
     *  least 0. @defaultValue 1 */
    rayTracedShadowsAvoidSelfIntersectionTraceDistance: nonNegative(
      'rayTracedShadowsAvoidSelfIntersectionTraceDistance',
      1,
    ),
    /** Whether geometry casts ray-traced shadows from both faces (true, the default); false passes
     *  back faces. @defaultValue true */
    rayTracedShadowsTwoSidedGeometry: flag('rayTracedShadowsTwoSidedGeometry', true),
    /** Whether a shadow ray ends at the first primitive it meets rather than the nearest (true, the
     *  default); it may denoise worse in some cases. @defaultValue true */
    rayTracedShadowsAcceptFirstHit: flag('rayTracedShadowsAcceptFirstHit', true),
    /** The distance from the eye, in centimetres (4000 by default), where the ray-traced shadow of
     *  a subsurface or hair pixel starts to take the light transmitted through it in place of its
     *  occlusion. Takes a finite number of at least 0. @defaultValue 4000 */
    rayTracedShadowsLODTransitionStart: nonNegative('rayTracedShadowsLODTransitionStart', 4000),
    /** The distance from the eye, in centimetres (5000 by default), from which the ray-traced
     *  shadow of a subsurface or hair pixel is only the light transmitted through it. Takes a
     *  finite number of at least 0. @defaultValue 5000 */
    rayTracedShadowsLODTransitionEnd: nonNegative('rayTracedShadowsLODTransitionEnd', 5000),
    /** How far from a pixel, in centimetres (10000 by default, from 1000 to 1000000), a directional
     *  light's ray goes back toward it to measure the thickness of a subsurface or hair pixel.
     *  Takes a number from 1000 to 1000000. @defaultValue 10000 */
    rayTracedShadowsDirectionalLightTraceDistance: number(
      'rayTracedShadowsDirectionalLightTraceDistance',
      10000,
      [1000, 1000000],
    ),
    /** Whether the ray-traced shadow of a light with a size is denoised (true, the default): the
     *  penumbra is found from the distance to the nearest occluder, reconstructed, pre-convolved
     *  and accumulated over the images. @defaultValue true */
    rayTracedShadowsDenoiser: flag('rayTracedShadowsDenoiser', true),
    /** The most samples of the shadow denoiser's reconstruction (8 by default, from 1 to 56). Takes
     *  a whole number from 1 to 56. @defaultValue 8 */
    rayTracedShadowsDenoiserReconstructionSamples: integer(
      'rayTracedShadowsDenoiserReconstructionSamples',
      8,
      [1, 56],
    ),
    /** The number of pre-convolution passes of the shadow denoiser after the reconstruction (1 by
     *  default, from 0 to 4). Takes a whole number from 0 to 4. @defaultValue 1 */
    rayTracedShadowsDenoiserPreConvolution: integer(
      'rayTracedShadowsDenoiserPreConvolution',
      1,
      [0, 4],
    ),
    /** Whether the shadow denoiser accumulates the shadow over the images (true, the default).
     *  @defaultValue true */
    rayTracedShadowsDenoiserTemporalAccumulation: flag(
      'rayTracedShadowsDenoiserTemporalAccumulation',
      true,
    ),
    /** The samples of the convolution the shadow denoiser applies to the accumulated history (1 by
     *  default, from 1 to 56); 1 runs no convolution. Takes a whole number from 1 to 56.
     *  @defaultValue 1 */
    rayTracedShadowsDenoiserHistoryConvolutionSamples: integer(
      'rayTracedShadowsDenoiserHistoryConvolutionSamples',
      1,
      [1, 56],
    ),
  }))()

/** The field of one ray-traced shadow setting of the view. */
export type RayTracedShadowField = keyof typeof RAY_TRACED_SHADOW_RULES
/** The ray-traced shadow settings of the view, every field set. */
export type RayTracedShadowSettings = SettingValues<typeof RAY_TRACED_SHADOW_RULES>

/** What a light asks of the ray-traced shadows: none, the view's setting, or always (`castRayTracedShadow`). */
export const CAST_RAY_TRACED_SHADOW_CHOICES = ['disabled', 'useProjectSetting', 'enabled'] as const
/** What one light asks of the ray-traced shadows (`castRayTracedShadow`), as Unreal's
 *  `CastRaytracedShadow`: `'disabled'` none, `'useProjectSetting'` the view's setting, `'enabled'`
 *  always. */
export type CastRayTracedShadow = (typeof CAST_RAY_TRACED_SHADOW_CHOICES)[number]

/** The kinds of light the view's switches name. */
export type RayTracedShadowLightKind = 'directional' | 'point' | 'spot' | 'rect'

/** Whether a light of `kind` that asks `cast` casts its shadow by rays under `settings`: its kind is allowed, then
 *  `'enabled'` always, `'useProjectSetting'` where the view's `rayTracedShadows` is on, `'disabled'` never. */
export function lightRayTraced(
  settings: Pick<
    RayTracedShadowSettings,
    | 'rayTracedShadows'
    | 'rayTracedShadowsDirectionalLights'
    | 'rayTracedShadowsPointLights'
    | 'rayTracedShadowsSpotLights'
    | 'rayTracedShadowsRectLights'
  >,
  kind: RayTracedShadowLightKind,
  cast: CastRayTracedShadow,
) {
  const allowed = {
    /** Whether directional lights may cast ray-traced shadows (true, the default), whatever they or
     *  rayTracedShadows ask. @defaultValue true */
    directional: settings.rayTracedShadowsDirectionalLights,
    /** Whether point lights may cast ray-traced shadows (true, the default), whatever they or
     *  rayTracedShadows ask. @defaultValue true */
    point: settings.rayTracedShadowsPointLights,
    /** Whether spot lights may cast ray-traced shadows (true, the default), whatever they or
     *  rayTracedShadows ask. @defaultValue true */
    spot: settings.rayTracedShadowsSpotLights,
    /** Whether rect lights may cast ray-traced shadows (true, the default), whatever they or
     *  rayTracedShadows ask. @defaultValue true */
    rect: settings.rayTracedShadowsRectLights,
  }[kind]
  return (
    allowed && (cast === 'enabled' || (cast === 'useProjectSetting' && settings.rayTracedShadows))
  )
}
