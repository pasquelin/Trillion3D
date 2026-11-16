import {
  choiceSetting as choice,
  flagSetting as flag,
  integerSetting as integer,
  rulesOf,
} from './settingRules.ts'

/**
 * The reflections' hit shading (`packages/sdk-browser/src/modules/reflections/hitShading/`), settings of the reflections family
 * (`./reflectionOptions.ts`, which lists `HIT_SHADING_RULES`): run-time settings as `./settingRules.ts` says, each default the reference's.
 *
 * WHAT IT IS. A reflection ray that meets the scene's triangles reads the light the surface atlas holds at the hit. With the hit shading the
 * hits that need it are traced again, sorted by material, and lit where they stand: the hit's own material (diffuse colour, emission) lit by the
 * scene's lights with a shadow ray each, plus the surface atlas's indirect light (or, with `hardwareRayTracingHitShadingSkylight`, the sky light's).
 *
 * - `reflectionHardwareRayTracingHitShading`, off — the second trace for the hits the surface atlas cannot light (no imprint gave any light);
 * - `hardwareRayTracingLightingMode`, `'surfaceAtlas'` — `'hitShading'` and `'hitShadingForReflections'` light every hit of the reflections
 *   where it stands, `'surfaceAtlas'` leaves it to the setting above; `'hitShading'` alone lights the hits of the view probes' rays and of the probe cache's too (the reference's
 *   `GetHitShadingMode == HitShading` gate of both), the other two keep the surface atlas for them;
 * - `hardwareRayTracingHitShadingAllowed`, on — the scalability switch that lets any of them be on;
 * - `reflectionHardwareRayTracingBucketMaterials`, on — the traces of the second pass are sorted by material so that the threads that follow one another shade the same one;
 * - `hardwareRayTracingHitShadingDirectLighting`, on — the lights are evaluated at the hit, the material's whole response (diffuse and specular lobe) toward the eye; off, the surface atlas's own light is read as it stands (with the sky light on, the hit has the sky light's terms alone);
 * - `hardwareRayTracingHitShadingShadowMode`, `'soft'` — `'off'` no shadow, `'hard'` one ray to the centre of the light, `'soft'` one ray to a point of its source;
 * - `hardwareRayTracingHitShadingSkylight`, `'standalone'` — the sky light's unshadowed irradiance in place of the surface atlas's indirect light: `'off'`, `'on'`, or
 *   `'standalone'`, on only when the project has no surface-atlas indirect lighting (never here: the engine always has it);
 * - `hardwareRayTracingHitShadingCubeCaptures`, off — with the sky light on, the hit's specular is the top layer's reflectance on the sky light's filtered cube (the cube captures' only source here) along the reflected ray, in place of the rough share of the irradiance;
 * - `hardwareRayTracingHitShadingForceOpaque`, off — the hit shading's own trace (the one that meets the hit again) skips the any-hit test of the masks;
 * - `hardwareRayTracingHitShadingShadowTranslucencyMode`, `'masked'` — `'opaque'`, `'masked'` or `'fractional'`: whether the shadow rays cut the masked and the translucent surfaces;
 * - `reflectionMaxBounces`, 1 — the reflection rays that continue from a lit hit, a mirror seen in a mirror: 1 is a single ray, more follow the hit's own specular reflection (the surfaces rougher than the reflections trace keep the rough approximation of the light), each hit lit as the first;
 * - `reflectionRayTracedTranslucentRefractions`, on — the project's switch that lets the translucent surfaces be traced through (the reference's per-project setting; the refraction events below need it);
 * - `reflectionMaxRefractionBounces`, 0 — the refraction events of a path: with 1 or more, the hit shading meets the translucent surfaces (they are no longer passed by) and the path goes on through each, weighed by what the surface lets through, up to that many times;
 * - `rayTracingLightGridResolution`, 256 — the cells a side of the 2D light grid that culls the lights out of the hit shading's loop (the lights that reach a hit are found in its cell; the suns are always looped over);
 * - `rayTracingLightGridMaxCount`, 128 — the most lights a cell keeps (the lesser of it and the number of local lights is used);
 * - `rayTracingLightGridAxis`, -1 — the axis the grid is projected along: 0 to 2 forces one, -1 picks, cell by cell, the axis whose cell keeps the fewest lights.
 */

/** The reflection bounces the hit shading follows: the most a path is given (the reference's bound). */
const HIT_SHADING_MAX_BOUNCES = 64

/** The modes of `hardwareRayTracingLightingMode`. */
const HIT_SHADING_MODES = ['surfaceAtlas', 'hitShading', 'hitShadingForReflections'] as const
/** The shadow modes of the hit shading. */
const HIT_SHADING_SHADOW_MODES = ['off', 'hard', 'soft'] as const
/** The sky light modes of the hit shading. */
const HIT_SHADING_SKYLIGHT_MODES = ['off', 'on', 'standalone'] as const
/** How the shadow rays treat the translucent and masked surfaces. */
const HIT_SHADING_TRANSLUCENCY_MODES = ['opaque', 'masked', 'fractional'] as const

/** The most cells a side of the light grid has. */
const LIGHT_GRID_MAX_RESOLUTION = 2048
/** The most lights a cell of the light grid can keep. */
const LIGHT_GRID_MAX_COUNT = 65536

/** The hit shading's settings by field, each with the reference's default. */
export const HIT_SHADING_RULES = /* @__PURE__ */ rulesOf({
  /** Whether the reflection hits the surface atlas cannot light (no imprint gave any light) are traced
   *  again and lit where they stand, with the hit's own material and the scene's lights (off by
   *  default). @defaultValue false */
  reflectionHardwareRayTracingHitShading: flag('reflectionHardwareRayTracingHitShading', false),
  /** Whether the traces of that second pass are sorted by material so that neighbouring threads
   *  shade the same one (on by default). @defaultValue true */
  reflectionHardwareRayTracingBucketMaterials: flag(
    'reflectionHardwareRayTracingBucketMaterials',
    true,
  ),
  /** 'surfaceAtlas' (the default) lights the reflection hits from the surface atlas; 'hitShading'
   *  and 'hitShadingForReflections' light every hit of the reflections where it stands;
   *  'hitShading' alone lights the hits of the view probes' rays and of the probe cache's
   *  rays the same way (the other two keep the surface atlas for them). Takes one of
   *  'surfaceAtlas', 'hitShading', 'hitShadingForReflections'. @defaultValue "surfaceAtlas" */
  hardwareRayTracingLightingMode: choice(
    'hardwareRayTracingLightingMode',
    'surfaceAtlas',
    HIT_SHADING_MODES,
  ),
  /** Scalability switch (on by default): false forbids the hit shading whatever the other settings
   *  say. @defaultValue true */
  hardwareRayTracingHitShadingAllowed: flag('hardwareRayTracingHitShadingAllowed', true),
  /** Whether the scene's lights are evaluated at the hit (on by default), the material's whole
   *  response toward the eye (diffuse and specular lobe); off, the surface atlas's own light is
   *  read as it stands (the sky light's terms alone when it is on). @defaultValue true */
  hardwareRayTracingHitShadingDirectLighting: flag(
    'hardwareRayTracingHitShadingDirectLighting',
    true,
  ),
  /** 'off', 'hard' (a shadow ray to the light's centre) or 'soft' (the default: a ray to a point of
   *  its source) for the lights evaluated at the hit. Takes one of 'off', 'hard', 'soft', true or
   *  false. @defaultValue "soft" */
  hardwareRayTracingHitShadingShadowMode: choice(
    'hardwareRayTracingHitShadingShadowMode',
    'soft',
    HIT_SHADING_SHADOW_MODES,
  ),
  /** The sky light's unshadowed irradiance at the hit in place of the surface atlas's indirect
   *  light: 'off', 'on', or 'standalone' (the default: on only without surface-atlas indirect
   *  lighting, so never in this engine). Takes one of 'off', 'on', 'standalone', true or false.
   *  @defaultValue "standalone" */
  hardwareRayTracingHitShadingSkylight: choice(
    'hardwareRayTracingHitShadingSkylight',
    'standalone',
    HIT_SHADING_SKYLIGHT_MODES,
  ),
  /** With the sky light on, whether the hit's specular is its reflectance on the reflected ray's
   *  reading of the filtered sky cube (the cube captures' only source here) in place of the
   *  rough share of the irradiance (off by default). @defaultValue false */
  hardwareRayTracingHitShadingCubeCaptures: flag(
    'hardwareRayTracingHitShadingCubeCaptures',
    false,
  ),
  /** Whether the trace of the hit shading that meets the hit again skips the any-hit test of the
   *  masks (off by default). @defaultValue false */
  hardwareRayTracingHitShadingForceOpaque: flag('hardwareRayTracingHitShadingForceOpaque', false),
  /** 'opaque' (every surface blocks), 'masked' (the default: masked surfaces are cut by their
   *  alpha) or 'fractional' (masked surfaces are cut, translucent ones let through the share their
   *  coverage leaves) for the shadow rays of the hit shading. Takes one of 'opaque', 'masked',
   *  'fractional'. @defaultValue "masked" */
  hardwareRayTracingHitShadingShadowTranslucencyMode: choice(
    'hardwareRayTracingHitShadingShadowTranslucencyMode',
    'masked',
    HIT_SHADING_TRANSLUCENCY_MODES,
  ),
  /** The most reflection rays a path of the hit shading has, from 1 (the default: a single ray, no
   *  mirror seen in a mirror) to 64: from a lit hit the path goes on along the hit's own specular
   *  reflection while the surfaces it met are smooth enough for the reflections to trace, each hit
   *  lit as the first and weighed by the top layer's reflectance met. Takes a whole number from 1
   *  to 64. @defaultValue 1 */
  reflectionMaxBounces: integer('reflectionMaxBounces', 1, [1, HIT_SHADING_MAX_BOUNCES]),
  /** The project's switch (on by default) that lets the hit shading trace through the translucent
   *  surfaces: off, `reflectionMaxRefractionBounces` does nothing. @defaultValue true */
  reflectionRayTracedTranslucentRefractions: flag(
    'reflectionRayTracedTranslucentRefractions',
    true,
  ),
  /** The refraction events a path of the hit shading goes through after the first (0 by default:
   *  the translucent surfaces are passed by). Takes a whole number from 0 to 63. @defaultValue 0 */
  reflectionMaxRefractionBounces: integer('reflectionMaxRefractionBounces', 0, [
    0,
    HIT_SHADING_MAX_BOUNCES - 1,
  ]),
  /** The cells a side (256 by default, from 1 to 2048) of the 2D light grid that culls the lights
   *  out of the hit shading's loop: the box that holds the local lights' reach is cut in that many
   *  cells a side along each axis, and a hit loops over the suns and the lights of its cell alone.
   *  Takes a whole number from 1 to 2048. @defaultValue 256 */
  rayTracingLightGridResolution: integer('rayTracingLightGridResolution', 256, [
    1,
    LIGHT_GRID_MAX_RESOLUTION,
  ]),
  /** The most lights a cell of the light grid keeps (128 by default, from 1 to 65536; the lesser of
   *  it and the number of local lights is used). Takes a whole number from 1 to 65536.
   *  @defaultValue 128 */
  rayTracingLightGridMaxCount: integer('rayTracingLightGridMaxCount', 128, [
    1,
    LIGHT_GRID_MAX_COUNT,
  ]),
  /** The axis the light grid is projected along: 0 (x), 1 (y) or 2 (z) forces one, -1 (the default)
   *  or 3 picks, cell by cell, the axis whose cell keeps the fewest lights. Takes a whole number
   *  from -1 to 3. @defaultValue -1 */
  rayTracingLightGridAxis: integer('rayTracingLightGridAxis', -1, [-1, 3]),
})

/** The fields of `HIT_SHADING_RULES`. */
export type HitShadingField = keyof typeof HIT_SHADING_RULES

/** The values of the settings above, as the reflections' resolved values hold them. */
export interface HitShadingValues {
  reflectionHardwareRayTracingHitShading: boolean
  reflectionHardwareRayTracingBucketMaterials: boolean
  hardwareRayTracingLightingMode: (typeof HIT_SHADING_MODES)[number]
  hardwareRayTracingHitShadingAllowed: boolean
  hardwareRayTracingHitShadingDirectLighting: boolean
  hardwareRayTracingHitShadingShadowMode: (typeof HIT_SHADING_SHADOW_MODES)[number]
  hardwareRayTracingHitShadingSkylight: (typeof HIT_SHADING_SKYLIGHT_MODES)[number]
  hardwareRayTracingHitShadingCubeCaptures: boolean
  hardwareRayTracingHitShadingForceOpaque: boolean
  hardwareRayTracingHitShadingShadowTranslucencyMode: (typeof HIT_SHADING_TRANSLUCENCY_MODES)[number]
  reflectionMaxBounces: number
  reflectionRayTracedTranslucentRefractions: boolean
  reflectionMaxRefractionBounces: number
  rayTracingLightGridResolution: number
  rayTracingLightGridMaxCount: number
  rayTracingLightGridAxis: number
}

/** The light grid's settings: the cells a side, the most lights a cell keeps, and the axis the grid is built along (0 to 2 forces one, 3 picks the best cell by cell). */
export interface LightGridSettings {
  resolution: number
  maxCount: number
  axis: number
}

/** What the reflections' kernels read of the hit shading. */
export interface HitShadingSettings {
  /** Whether the second pass runs (the scalability switch allowing it, then the lighting mode or the reflections' own setting). */
  on: boolean
  /** Whether every hit is lit again (a lighting mode other than the surface atlas), not only the ones the cache could not light. */
  forced: boolean
  /** Whether the rays of the view probes and of the probe cache light their hits where they stand: the lighting mode is `'hitShading'` (not `'hitShadingForReflections'`) and the scalability switch allows it. */
  probes: boolean
  /** Whether the traces of the second pass are sorted by material. */
  bucket: boolean
  direct: boolean
  /** 0 no shadow, 1 a ray to the light's centre, 2 a ray to a point of its source. */
  shadowMode: number
  /** Whether the sky light's irradiance is lit onto the hit in place of the surface atlas's indirect light. */
  skylight: boolean
  captures: boolean
  forceOpaque: boolean
  /** 0 every shadow ray sees the surfaces opaque, 1 it cuts the masked ones, 2 it cuts the masked and the translucent ones. */
  translucencyMode: number
  /** The most reflection rays a path of the hit shading has (1 to `HIT_SHADING_MAX_BOUNCES`). */
  bounces: number
  /** The refraction events a path goes through after the first: 0 passes the translucent surfaces by, as the hit shading always did. */
  refractions: number
  /** The most vertices a path of the hit shading holds: `bounces` for each of its `1 + refractions` stretches, which sizes its radiance buffer. */
  vertices: number
  /** The grid that culls the lights the hits are lit by. */
  lightGrid: LightGridSettings
}

/** The hit shading of the reflections' values: the reference's gates (`GetHitShadingMode`, `UseHitShading`) and the numbers its kernels read. */
export function hitShadingOf(values: HitShadingValues): HitShadingSettings {
  const allowed = values.hardwareRayTracingHitShadingAllowed
  const forced = allowed && values.hardwareRayTracingLightingMode !== 'surfaceAtlas'
  const skylight = values.hardwareRayTracingHitShadingSkylight
  // The path's refraction stretches, the first included, are at most `HIT_SHADING_MAX_BOUNCES`: the setting's bound.
  const refractions = values.reflectionRayTracedTranslucentRefractions
    ? values.reflectionMaxRefractionBounces
    : 0
  return {
    on: forced || (allowed && values.reflectionHardwareRayTracingHitShading),
    forced,
    probes: allowed && values.hardwareRayTracingLightingMode === 'hitShading',
    bucket: values.reflectionHardwareRayTracingBucketMaterials,
    direct: values.hardwareRayTracingHitShadingDirectLighting,
    shadowMode: HIT_SHADING_SHADOW_MODES.indexOf(values.hardwareRayTracingHitShadingShadowMode),
    skylight: skylight === 'on',
    captures: values.hardwareRayTracingHitShadingCubeCaptures,
    forceOpaque: values.hardwareRayTracingHitShadingForceOpaque,
    translucencyMode: HIT_SHADING_TRANSLUCENCY_MODES.indexOf(
      values.hardwareRayTracingHitShadingShadowTranslucencyMode,
    ),
    bounces: values.reflectionMaxBounces,
    refractions,
    vertices: values.reflectionMaxBounces * (1 + refractions),
    lightGrid: {
      resolution: values.rayTracingLightGridResolution,
      maxCount: values.rayTracingLightGridMaxCount,
      // A negative axis is the automatic one: the builder takes any axis from 3 up as that.
      axis: values.rayTracingLightGridAxis < 0 ? 3 : values.rayTracingLightGridAxis,
    },
  }
}

/** Whether the hit shading's passes run: it is on, and lights the hit by something that is not the surface atlas's own final light (the direct lighting or the sky light — with neither, the reference reads that light as it stands). */
export const hitShadingRuns = (hit: HitShadingSettings) => hit.on && (hit.direct || hit.skylight)

/** Whether the passes that light the hits of the view probes' and the probe cache's rays run: the mode lights them, and it lights by something that is not the surface atlas's own final light (as `hitShadingRuns`). */
export const hitShadingProbesRun = (hit: HitShadingSettings) =>
  hit.probes && (hit.direct || hit.skylight)
