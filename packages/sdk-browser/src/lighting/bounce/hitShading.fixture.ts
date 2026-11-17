import { hitShadingOf } from '../../../../sdk-core/src/contracts/hitShadingOptions.ts'

export const hit = (over = {}) =>
  hitShadingOf({
    reflectionHardwareRayTracingHitShading: false,
    reflectionHardwareRayTracingBucketMaterials: true,
    hardwareTraceShadingMode: 'hitShading',
    hardwareRayTracingHitShadingAllowed: true,
    hardwareRayTracingHitShadingDirectLighting: true,
    hardwareRayTracingHitShadingShadowMode: 'soft',
    hardwareRayTracingHitShadingSkylight: 'standalone',
    hardwareRayTracingHitShadingCubeCaptures: true,
    hardwareRayTracingHitShadingForceOpaque: false,
    hardwareRayTracingHitShadingShadowTranslucencyMode: 'masked',
    reflectionMaxBounces: 5,
    reflectionRayTracedTranslucentRefractions: true,
    reflectionMaxRefractionBounces: 3,
    hitLightCellCount: 256,
    hitLightCellMaxLights: 128,
    hitLightCellAxis: -1,
    ...over,
  })
