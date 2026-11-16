import {
  atOpen,
  choiceSetting as choice,
  contextReader,
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * The run-time settings of the single-layer water (`packages/sdk-browser/src/modules/water/`): a
 * surface whose material graph wires one of the water outputs (`scatteringCoefficients`,
 * `absorptionCoefficients`, `phaseG`, `colorScaleBehindWater`) is a body of water seen through one
 * layer. It is drawn after the opaque scene, on a copy of the scene's colour and depth taken without it:
 * the water's volume between its surface and the scene behind is integrated analytically (in-scattering
 * of the sun and of the ambient light, colored absorption of what lies behind), what lies behind is read
 * where the refraction moved the pixel (and the pixel's depth where the water is shallow), and the
 * reflections of the surface are traced as the transparents' front layer is. Run-time settings, as
 * `./settingRules.ts` says; each default is the reference's, and the quality levels write none of them.
 *
 * THE SWITCH. `singleLayerWater` turns the whole system off: no water is drawn.
 *
 * THE REFLECTIONS. `singleLayerWaterReflection` picks the technique: `'enabled'`, the one of the rest
 * of the scene (the traced front layer, always on the water however `reflectionFrontLayer` is set);
 * `'disabled'`, no reflection on the water at all; `'captures'`, the reflection captures and the sky
 * only; `'screenSpace'`, the screen's march and the captures, at the full resolution and with no scene ray, no
 * far screen trace, no reconstruction and no spatial filter. The trace of the water's
 * reflections is cast at `singleLayerWaterReflectionDownsample` times fewer pixels a side (1 or 2),
 * (`singleLayerWaterReflectionCheckerboard`: blocks of that many pixels across and one down), with a rebuild from the rays around a pixel (`singleLayerWaterReflectionReconstruction`) and a temporal and spatial
 * denoising (`singleLayerWaterReflectionDenoising`); the screen march's own temporal filter is
 * `singleLayerWaterReflectionTemporal`.
 *
 * THE REFRACTION. What lies behind the water is read on a copy of the scene at
 * `singleLayerWaterRefractionDownsample` times fewer pixels a side (1 or 2). With
 * `singleLayerWaterRefractionCulling`, the pixels where the refraction would show nothing worth the cost are
 * skipped: those farther than `singleLayerWaterRefractionDistanceCulling` metres from the camera, whose Fresnel
 * reflection is above `singleLayerWaterRefractionFresnelCulling`, or where the water is deeper than
 * `singleLayerWaterRefractionDepthCulling` metres, each faded over its own range; a value of 0 leaves that test out.
 *
 * THE SHADOWS. The sun's shadow on the water comes from the shadow maps, read for the water's pixel. The sun's
 * light on the water — its diffuse and specular share and its in-scattering in the volume — is kept apart
 * from the rest (the separated sun) when the distance-field shadow (`singleLayerWaterDistanceFieldShadow`,
 * which needs `singleLayerWaterShadersSupportDistanceFieldShadow`, decided when the world opens, and a scene whose
 * meshes have fields) or the shadow-map filtering (`singleLayerWaterVsmFiltering`, which needs
 * `singleLayerWaterShadersSupportVsmFiltering`) is on; the composite then lays it over the water. The sun's
 * distance-field shadow leaves out the meshes made of clusters, which the shadow maps draw at any distance, and every
 * mesh the engine draws is made of them: the separated sun is laid unshadowed by it. With the filtering the sun's
 * shadow is the full trace the opaque surfaces get, not one sample. The clouds' shadow on the sun that lights the
 * water's volume is `singleLayerWaterCloudShadow`.
 *
 * THE PASSES. `singleLayerWaterDepthPrepass` draws the water's depth first, `singleLayerWaterTiledComposite`
 * and `singleLayerWaterTiledSceneColorCopy` restrict the reflection composite and the scene copy to the
 * 8 by 8 tiles that hold water, `singleLayerWaterWaveOps` lists those tiles with subgroup operations where the
 * device grants them, and `singleLayerWaterOptimizedClear` copies the scene's depth over the view alone.
 * `singleLayerWaterUnderwaterFogWhenCameraIsAboveWater` lays the height fog on the scene copy behind the water, at the depths of the copy,
 * even when the camera is above the water.
 *
 * THE CAMERA AND THE WATER. Each image the camera is tested against the water bodies (the surfaces whose material is single-layer water, a
 * body being the volume under the footprint of the surface, down to its depth (`mesh.waterBody.depth`), up to the surface at rest and its crest, the highest of its waves, `mesh.waves`; only a body with an underwater material, `mesh.waterBody.underwaterPostProcess`, is weighed, ranked by `mesh.waterBody.overlapPriority`, and a body is skipped where the camera stands inside a `WaterExclusionVolume` (`object.waterExclusion()`) that excludes it):
 * a sphere of `singleLayerWaterUnderwaterTraceDistance` metres swept from the camera up by that distance finds the bodies near it, a sphere of
 * `singleLayerWaterUnderwaterPreciseTraceDistance` metres at the camera refines them when the camera is under a body's surface, and the camera
 * is under water when it is no higher than the surface, possibly in the water when it is within a wave's crest and the distance of the near
 * plane's corner of it. A camera possibly in the water has the clouds composed into the scene copy behind the water as well; a camera under water
 * has the sky, the fog and the clouds composed before the water, not after it. `singleLayerWaterUnderwaterTest` turns the test off: no camera is
 * ever in the water.
 *
 * Not ported: `r.Water.SingleLayer.ForceVelocity` (deprecated and ignored by the reference itself),
 * `r.Water.SingleLayer.MobileFallback` and `r.ParallelSingleLayerWaterPass` (a mobile renderer and a
 * render-thread parallelism this engine does not have).
 */

/** The reflection techniques of `singleLayerWaterReflection`, the reference's default first. */
const WATER_REFLECTIONS = ['enabled', 'disabled', 'captures', 'screenSpace'] as const

/** The passes of `singleLayerWaterVelocityOutputPass`, the reference's default first. */
const WATER_VELOCITY_PASSES = ['depthPrepass', 'none', 'basePass'] as const

/** The water's run-time settings by field, each with the reference's default. */
export const SINGLE_LAYER_WATER_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the single-layer water is drawn; true by default. @defaultValue true */
    singleLayerWater: flag('singleLayerWater', true),
    /** The reflection technique of the water: 'enabled' (the default), the traced front layer as
     *  the rest of the scene reflects, always on the water; 'disabled', no reflection; 'captures',
     *  the reflection captures and the sky only; 'screenSpace', the screen march and the captures,
     *  no scene ray. Takes one of 'enabled', 'disabled', 'captures', 'screenSpace'. @defaultValue
     *  "enabled" */
    singleLayerWaterReflection: choice('singleLayerWaterReflection', 'enabled', WATER_REFLECTIONS),
    /** Times fewer pixels a side (1 or 2) the water reflections are traced at; 1 by default. Takes
     *  a whole number from 1 to 2. @defaultValue 1 */
    singleLayerWaterReflectionDownsample: integer(
      'singleLayerWaterReflectionDownsample',
      1,
      [1, 2],
    ),
    /** Whether the downsampling of the water reflections is across alone, blocks of
     *  singleLayerWaterReflectionDownsample pixels by one, when that is 2; false by default.
     *  @defaultValue false */
    singleLayerWaterReflectionCheckerboard: flag('singleLayerWaterReflectionCheckerboard', false),
    /** Whether a pixel of the water rebuilds its reflection from the rays round it; false by
     *  default, the water's reflections being mostly mirrors. @defaultValue false */
    singleLayerWaterReflectionReconstruction: flag(
      'singleLayerWaterReflectionReconstruction',
      false,
    ),
    /** Whether the water reflections are denoised, temporally and spatially; false by default.
     *  @defaultValue false */
    singleLayerWaterReflectionDenoising: flag('singleLayerWaterReflectionDenoising', false),
    /** Whether the screen march's reflection on the water is filtered by the temporal pass; true by
     *  default. @defaultValue true */
    singleLayerWaterReflectionTemporal: flag('singleLayerWaterReflectionTemporal', true),
    /** Whether the reflection composite over the water draws only the 8 by 8 tiles that hold water;
     *  true by default. @defaultValue true */
    singleLayerWaterTiledComposite: flag('singleLayerWaterTiledComposite', true),
    /** Whether the copy of the scene the water refracts is made only on the tiles that hold water;
     *  true by default. @defaultValue true */
    singleLayerWaterTiledSceneColorCopy: flag('singleLayerWaterTiledSceneColorCopy', true),
    /** Whether the tiles that hold water are listed with subgroup operations where the device
     *  grants them; true by default. @defaultValue true */
    singleLayerWaterWaveOps: flag('singleLayerWaterWaveOps', true),
    /** Whether the water's depth is drawn first, ahead of its shading; true by default.
     *  @defaultValue true */
    singleLayerWaterDepthPrepass: flag('singleLayerWaterDepthPrepass', true),
    /** Whether the water's depth is cleared over the view alone, not the whole target; true by
     *  default. @defaultValue true */
    singleLayerWaterOptimizedClear: flag('singleLayerWaterOptimizedClear', true),
    /** Whether the height fog is also laid on the scene seen through the water, at the depth of
     *  what lies behind it, when the camera is above the water; false by default. @defaultValue
     *  false */
    singleLayerWaterUnderwaterFogWhenCameraIsAboveWater: flag(
      'singleLayerWaterUnderwaterFogWhenCameraIsAboveWater',
      false,
    ),
    /** Whether the camera is tested against the water bodies each image (a body: the volume under
     *  the footprint of a water surface, down to mesh.waterBody.depth, or to the geometry of the
     *  scene under the surface at the camera when unset; only bodies with
     *  mesh.waterBody.underwaterPostProcess are weighed, and not those a WaterExclusionVolume
     *  (object.waterExclusion()) excludes where the camera stands in it); true by default.
     *  @defaultValue true */
    singleLayerWaterUnderwaterTest: flag('singleLayerWaterUnderwaterTest', true),
    /** Metres of the sphere swept from the camera up by the same distance to find the water bodies
     *  near it; 1 by default. Takes a finite number of at least 0. @defaultValue 1 */
    singleLayerWaterUnderwaterTraceDistance: nonNegative(
      'singleLayerWaterUnderwaterTraceDistance',
      1,
    ),
    /** Metres of the sphere at the camera that verifies the camera overlaps a body once it is under
     *  the body's surface; 0.1 by default. Takes a finite number of at least 0. @defaultValue
     *  0.1 */
    singleLayerWaterUnderwaterPreciseTraceDistance: nonNegative(
      'singleLayerWaterUnderwaterPreciseTraceDistance',
      0.1,
    ),
    /** When the water writes its velocity, the vector the temporal pass and the motion blur read of
     *  a pixel: 'depthPrepass' (the default) right after the water's depth is drawn (without the
     *  depth pass, with the shading), 'basePass' with the shading, 'none' never, the pixel then
     *  moving as the surface behind it. Takes one of 'depthPrepass', 'none', 'basePass'.
     *  @defaultValue "depthPrepass" */
    singleLayerWaterVelocityOutputPass: choice(
      'singleLayerWaterVelocityOutputPass',
      'depthPrepass',
      WATER_VELOCITY_PASSES,
    ),
    /** Whether the water programs keep the sun apart from the rest of the water's light, for the
     *  sun's distance-field shadow; true by default. @defaultValue true */
    singleLayerWaterShadersSupportDistanceFieldShadow: atOpen(
      flag('singleLayerWaterShadersSupportDistanceFieldShadow', true),
    ),
    /** Whether the sun's light on the water is kept apart and shadowed by the classic
     *  distance-field cascade of the sun (shadowVirtualEnable off), traced on the water's depth and
     *  upsampled over the tiles that hold water; true by default. @defaultValue true */
    singleLayerWaterDistanceFieldShadow: flag('singleLayerWaterDistanceFieldShadow', true),
    /** Whether the water programs hold the full trace of the sun's shadow that
     *  singleLayerWaterVsmFiltering turns on; false by default. @defaultValue false */
    singleLayerWaterShadersSupportVsmFiltering: atOpen(
      flag('singleLayerWaterShadersSupportVsmFiltering', false),
    ),
    /** Whether the sun's shadow on the water is the full trace the opaque surfaces get, not one
     *  sample of the shadow map; false by default. @defaultValue false */
    singleLayerWaterVsmFiltering: flag('singleLayerWaterVsmFiltering', false),
    /** Whether the clouds shade the sun on the water; false by default. @defaultValue false */
    singleLayerWaterCloudShadow: flag('singleLayerWaterCloudShadow', false),
    /** Times fewer pixels a side (1 or 2) the copy of the scene the water refracts is made at; 1 by
     *  default. Takes a whole number from 1 to 2. @defaultValue 1 */
    singleLayerWaterRefractionDownsample: integer(
      'singleLayerWaterRefractionDownsample',
      1,
      [1, 2],
    ),
    /** Whether the refraction is skipped where it shows little (see the distance, Fresnel and depth
     *  cullings below); false by default. @defaultValue false */
    singleLayerWaterRefractionCulling: flag('singleLayerWaterRefractionCulling', false),
    /** Metres from the camera past which the refraction is skipped, from 0; 0 by default, no
     *  distance culling. Takes a finite number of at least 0. @defaultValue 0 */
    singleLayerWaterRefractionDistanceCulling: nonNegative(
      'singleLayerWaterRefractionDistanceCulling',
      0,
    ),
    /** Metres over which the refraction fades out before the distance culling, from 0; 4 by
     *  default. Takes a finite number of at least 0. @defaultValue 4 */
    singleLayerWaterRefractionDistanceCullingFadeRange: nonNegative(
      'singleLayerWaterRefractionDistanceCullingFadeRange',
      4,
    ),
    /** Fresnel reflectance, from 0 to 1, above which the refraction is skipped; 0 by default, no
     *  Fresnel culling. Takes a number from 0 to 1. @defaultValue 0 */
    singleLayerWaterRefractionFresnelCulling: number(
      'singleLayerWaterRefractionFresnelCulling',
      0,
      [0, 1],
    ),
    /** Fresnel range over which the refraction fades out before the Fresnel culling, from 0; 0.2 by
     *  default. Takes a finite number of at least 0. @defaultValue 0.2 */
    singleLayerWaterRefractionFresnelCullingFadeRange: nonNegative(
      'singleLayerWaterRefractionFresnelCullingFadeRange',
      0.2,
    ),
    /** Metres of water depth below which the refraction is skipped, from 0; 0 by default, no depth
     *  culling. Takes a finite number of at least 0. @defaultValue 0 */
    singleLayerWaterRefractionDepthCulling: nonNegative(
      'singleLayerWaterRefractionDepthCulling',
      0,
    ),
    /** Metres of depth over which the refraction fades out before the depth culling, from 0; 1 by
     *  default. Takes a finite number of at least 0. @defaultValue 1 */
    singleLayerWaterRefractionDepthCullingFadeRange: nonNegative(
      'singleLayerWaterRefractionDepthCullingFadeRange',
      1,
    ),
  }))()
/** The field of one setting of the water. */
export type SingleLayerWaterField = keyof typeof SINGLE_LAYER_WATER_RULES
/** The water's settings as a host writes them, by their fields: each its value, or nothing for its
 *  default. */
export type SingleLayerWaterOptions = SettingOptions<typeof SINGLE_LAYER_WATER_RULES>

/** The water setting `field` of a runtime's context (`contextReader`): its default where the context
 *  holds none. */
export const readSingleLayerWaterSetting = /* @__PURE__ */ contextReader(SINGLE_LAYER_WATER_RULES)
/** The water's settings with every field set. */
export type SingleLayerWaterValues = SettingValues<typeof SINGLE_LAYER_WATER_RULES>
