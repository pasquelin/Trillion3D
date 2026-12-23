import {
  HIT_SHADING_SHADOW_MODES,
  HIT_SHADING_TRANSLUCENCY_MODES,
  type HitShadingSettings,
  type HitShadingValues,
} from './hitShadingOptions.ts'

// The hit shading's settings resolved, which the renderer alone reads: apart from their rules, which
// a world's options are checked by, so that the core holds none of it.

/** The hit shading of the reflections' values: its gates and the numbers its kernels read. */
export function hitShadingOf(values: HitShadingValues): HitShadingSettings {
  const allowed = values.hardwareRayTracingHitShadingAllowed
  const forced = allowed && values.hardwareTraceShadingMode !== 'surfaceAtlas'
  const skylight = values.hardwareRayTracingHitShadingSkylight
  // The path's refraction stretches, the first included, are at most `HIT_SHADING_MAX_BOUNCES`: the setting's bound.
  const refractions = values.reflectionRayTracedTranslucentRefractions
    ? values.reflectionMaxRefractionBounces
    : 0
  return {
    on: forced || (allowed && values.reflectionHardwareRayTracingHitShading),
    forced,
    probes: allowed && values.hardwareTraceShadingMode === 'hitShading',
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
      resolution: values.hitLightCellCount,
      maxCount: values.hitLightCellMaxLights,
      // A negative axis is the automatic one: the builder takes any axis from 3 up as that.
      axis: values.hitLightCellAxis < 0 ? 3 : values.hitLightCellAxis,
    },
  }
}
