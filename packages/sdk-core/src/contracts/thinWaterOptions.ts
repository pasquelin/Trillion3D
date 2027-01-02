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
 * The run-time settings of the thin water (`packages/sdk-browser/src/modules/water/`): a
 * surface whose material graph wires one of the water outputs (`scatteringCoefficients`,
 * `absorptionCoefficients`, `phaseG`, `colorScaleBehindWater`) is a body of water seen through one
 * layer. It is drawn after the opaque scene, on a copy of the scene's colour and depth taken without it:
 * the water's volume between its surface and the scene behind is integrated analytically (in-scattering
 * of the sun and of the ambient light, colored absorption of what lies behind), what lies behind is read
 * where the refraction moved the pixel (and the pixel's depth where the water is shallow), and the
 * reflections of the surface are traced as the transparents' front layer is. Run-time settings, as
 * `./settingRules.ts` says; the quality levels write the two that follow the bent ray
 * (`THIN_WATER_PRESET_LEVELS`).
 *
 * THE SWITCH. `thinWater` turns the whole system off: no water is drawn.
 *
 * THE REFLECTIONS. `thinWaterReflection` picks the technique: `'enabled'`, the one of the rest
 * of the scene (the traced front layer, always on the water however `reflectionFrontLayer` is set);
 * `'disabled'`, no reflection on the water at all; `'captures'`, the cube captures and the sky
 * only; `'screenSpace'`, the screen's march and the captures, at the full resolution and with no scene ray, no
 * far screen trace, no reconstruction and no spatial filter. The trace of the water's
 * reflections is cast at `thinWaterReflectionDownsample` times fewer pixels a side (1 or 2),
 * (`thinWaterReflectionCheckerboard`: blocks of that many pixels across and one down), with a rebuild from the rays around a pixel (`thinWaterReflectionReconstruction`) and a temporal and spatial
 * denoising (`thinWaterReflectionDenoising`); the screen march's own temporal filter is
 * `thinWaterReflectionTemporal`.
 *
 * THE REFRACTION. What lies behind the water is read on a copy of the scene at
 * `thinWaterRefractionDownsample` times fewer pixels a side (1 or 2). The ray the water bends is followed
 * under the surface to the first thing it meets, at `thinWaterRefractionReads` places at most, `thinWaterRefractionStride` pixels
 * apart (counted in a view 1080 pixels high) where that many allow it, and a few more reads close to an object's edge; the depth pyramid spares the reads of the way nothing stands near. With
 * `thinWaterRefractionCulling`, the pixels where the refraction would show nothing worth the cost are
 * skipped: those farther than `thinWaterRefractionDistanceCulling` metres from the camera, whose Fresnel
 * reflection is above `thinWaterRefractionFresnelCulling`, or where the water is deeper than
 * `thinWaterRefractionDepthCulling` metres, each faded over its own range; a value of 0 leaves that test out.
 *
 * THE SHADOWS. The sun's shadow on the water comes from the shadow maps, read for the water's pixel. The sun's
 * light on the water — its diffuse and specular share and its in-scattering in the volume — is kept apart
 * from the rest (the separated sun) when the field shadow (`thinWaterFieldShadow`,
 * which needs `thinWaterShadersSupportFieldShadow`, decided when the world opens, and a scene whose
 * meshes have fields) or the shadow-map filtering (`thinWaterPagedShadowFiltering`, which needs
 * `thinWaterShadersSupportPagedShadowFiltering`) is on; the composite then lays it over the water. The sun's
 * field shadow leaves out the meshes made of clusters, which the shadow maps draw at any distance, and every
 * mesh the engine draws is made of them: the separated sun is laid unshadowed by it. With the filtering the sun's
 * shadow is the full trace the opaque surfaces get, not one sample. The clouds' shadow on the sun that lights the
 * water's volume is `thinWaterCloudShadow`.
 *
 * THE PASSES. `thinWaterDepthPrepass` draws the water's depth first, `thinWaterTiledComposite`
 * restricts the reflection composite to the 8 by 8 tiles that hold water, and `thinWaterTiledSceneColorCopy`
 * every pass that writes over the scene: the water reads the scene where it was lit, no copy of it is made. The
 * scene is copied whole without the depth prepass, with `thinWaterRefractionDownsample` at 2, where a fog is laid over
 * the surfaces behind the water, for a camera the surface may cross, and where the water covers more than a fifth of the view: a
 * whole copy is then the cheaper way. The image is the same either way. `thinWaterWaveOps`
 * lists those tiles with subgroup operations where the device grants them.
 * `thinWaterSteadyBed` keeps the edges of the bed steady in an image drawn smaller than its display, for GPU time.
 * `thinWaterUnderwaterFogWhenCameraIsAboveWater` lays the height fog on the scene copy behind the water, at the depths of the copy,
 * even when the camera is above the water. The sky seen through the water where no surface lies behind it takes its fog without this.
 *
 * THE CAMERA AND THE WATER. Each image the camera is tested against the water bodies (the surfaces whose material is thin water, a
 * body being the volume under the footprint of the surface, down to its depth (`mesh.waterBody.depth`), up to the surface at rest and its crest, the highest of its waves, `mesh.waves`; only a body with an underwater material, `mesh.waterBody.underwaterPostProcess`, is weighed, ranked by `mesh.waterBody.overlapPriority`, and a body is skipped where the camera stands inside a `WaterExclusionVolume` (`object.waterExclusion()`) that excludes it):
 * a sphere of `thinWaterUnderwaterTraceDistance` metres swept from the camera up by that distance finds the bodies near it, a sphere of
 * `thinWaterUnderwaterPreciseTraceDistance` metres at the camera refines them when the camera is under a body's surface, and the camera
 * is under water when it is no higher than the surface, possibly in the water when it is within a wave's crest and the distance of the near
 * plane's corner of it. A camera possibly in the water has the clouds composed into the scene copy behind the water as well; a camera under water
 * has the sky, the fog and the clouds composed before the water, not after it. `thinWaterUnderwaterTest` turns the test off: no camera is
 * ever in the water.
 */

/** The reflection techniques of `thinWaterReflection`, the default first. */
const WATER_REFLECTIONS = ['enabled', 'disabled', 'captures', 'screenSpace'] as const

/** The passes of `thinWaterVelocityOutputPass`, the default first. */
const WATER_VELOCITY_PASSES = ['depthPrepass', 'none', 'basePass'] as const

/** The settings of what the water shows through it: the copy it reads, how the bent ray is followed, where the refraction is skipped. */
const REFRACTION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Times fewer pixels a side (1 or 2) the copy of the scene the water refracts is made at; 1 by
     *  default. Takes a whole number from 1 to 2. @defaultValue 1 */
    thinWaterRefractionDownsample: integer('thinWaterRefractionDownsample', 1, [1, 2]),
    /** The most places of the image the ray the water bends is looked for at, on its way to what it
     *  meets under the surface, from 1 to 64; 12 by default. Takes a whole number from 1 to 64.
     *  @defaultValue 12 */
    thinWaterRefractionReads: integer('thinWaterRefractionReads', 12, [1, 64]),
    /** Pixels between two of those places, counted in a view 1080 pixels high, from 1 to 120; 6 by
     *  default. Takes a number from 1 to 120. @defaultValue 6 */
    thinWaterRefractionStride: number('thinWaterRefractionStride', 6, [1, 120]),
    /** Whether the refraction is skipped where it shows little (see the distance, Fresnel and depth
     *  cullings below); false by default. @defaultValue false */
    thinWaterRefractionCulling: flag('thinWaterRefractionCulling', false),
    /** Metres from the camera past which the refraction is skipped, from 0; 0 by default, no
     *  distance culling. Takes a finite number of at least 0. @defaultValue 0 */
    thinWaterRefractionDistanceCulling: nonNegative('thinWaterRefractionDistanceCulling', 0),
    /** Metres over which the refraction fades out before the distance culling, from 0; 4 by
     *  default. Takes a finite number of at least 0. @defaultValue 4 */
    thinWaterRefractionDistanceCullingFadeRange: nonNegative(
      'thinWaterRefractionDistanceCullingFadeRange',
      4,
    ),
    /** Fresnel reflectance, from 0 to 1, above which the refraction is skipped; 0 by default, no
     *  Fresnel culling. Takes a number from 0 to 1. @defaultValue 0 */
    thinWaterRefractionFresnelCulling: number('thinWaterRefractionFresnelCulling', 0, [0, 1]),
    /** Fresnel range over which the refraction fades out before the Fresnel culling, from 0; 0.2 by
     *  default. Takes a finite number of at least 0. @defaultValue 0.2 */
    thinWaterRefractionFresnelCullingFadeRange: nonNegative(
      'thinWaterRefractionFresnelCullingFadeRange',
      0.2,
    ),
    /** Metres of water depth below which the refraction is skipped, from 0; 0 by default, no depth
     *  culling. Takes a finite number of at least 0. @defaultValue 0 */
    thinWaterRefractionDepthCulling: nonNegative('thinWaterRefractionDepthCulling', 0),
    /** Metres of depth over which the refraction fades out before the depth culling, from 0; 1 by
     *  default. Takes a finite number of at least 0. @defaultValue 1 */
    thinWaterRefractionDepthCullingFadeRange: nonNegative(
      'thinWaterRefractionDepthCullingFadeRange',
      1,
    ),
    /** Whether the edges of what lies under the water stay steady and unbroken in an image drawn
     *  smaller than its display; false by default. @defaultValue false */
    thinWaterSteadyBed: flag('thinWaterSteadyBed', false),
  }))()

/** The water's run-time settings by field, each with its default. */
export const THIN_WATER_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the thin water is drawn; true by default. @defaultValue true */
    thinWater: flag('thinWater', true),
    /** The reflection technique of the water: 'enabled' (the default), the traced front layer as
     *  the rest of the scene reflects, always on the water; 'disabled', no reflection; 'captures',
     *  the cube captures and the sky only; 'screenSpace', the screen march and the captures, no
     *  scene ray. Takes one of 'enabled', 'disabled', 'captures', 'screenSpace'. @defaultValue
     *  "enabled" */
    thinWaterReflection: choice('thinWaterReflection', 'enabled', WATER_REFLECTIONS),
    /** Times fewer pixels a side (1 or 2) the water reflections are traced at; 1 by default. Takes
     *  a whole number from 1 to 2. @defaultValue 1 */
    thinWaterReflectionDownsample: integer('thinWaterReflectionDownsample', 1, [1, 2]),
    /** Whether the downsampling of the water reflections is across alone, blocks of
     *  thinWaterReflectionDownsample pixels by one, when that is 2; false by default. @defaultValue
     *  false */
    thinWaterReflectionCheckerboard: flag('thinWaterReflectionCheckerboard', false),
    /** Whether a pixel of the water rebuilds its reflection from the rays round it; false by
     *  default, the water's reflections being mostly mirrors. @defaultValue false */
    thinWaterReflectionReconstruction: flag('thinWaterReflectionReconstruction', false),
    /** Whether the water reflections are denoised, temporally and spatially; false by default.
     *  @defaultValue false */
    thinWaterReflectionDenoising: flag('thinWaterReflectionDenoising', false),
    /** Whether the screen march's reflection on the water is filtered by the temporal pass; true by
     *  default. @defaultValue true */
    thinWaterReflectionTemporal: flag('thinWaterReflectionTemporal', true),
    /** Whether the reflection composite over the water draws only the 8 by 8 tiles that hold water;
     *  true by default. @defaultValue true */
    thinWaterTiledComposite: flag('thinWaterTiledComposite', true),
    /** Whether the water's passes write only the tiles that hold water, with no copy of the scene
     *  where the other settings allow; true by default. @defaultValue true */
    thinWaterTiledSceneColorCopy: flag('thinWaterTiledSceneColorCopy', true),
    /** Whether the tiles that hold water are listed with subgroup operations where the device
     *  grants them; true by default. @defaultValue true */
    thinWaterWaveOps: flag('thinWaterWaveOps', true),
    /** Whether the water's depth is drawn first, ahead of its shading; true by default.
     *  @defaultValue true */
    thinWaterDepthPrepass: flag('thinWaterDepthPrepass', true),
    /** Whether the height fog is also laid on the scene seen through the water, at the depth of
     *  what lies behind it, when the camera is above the water; false by default. @defaultValue
     *  false */
    thinWaterUnderwaterFogWhenCameraIsAboveWater: flag(
      'thinWaterUnderwaterFogWhenCameraIsAboveWater',
      false,
    ),
    /** Whether the camera is tested against the water bodies each image (a body: the volume under
     *  the footprint of a water surface, down to mesh.waterBody.depth, or to the geometry of the
     *  scene under the surface at the camera when unset; only bodies with
     *  mesh.waterBody.underwaterPostProcess are weighed, and not those a WaterExclusionVolume
     *  (object.waterExclusion()) excludes where the camera stands in it); true by default.
     *  @defaultValue true */
    thinWaterUnderwaterTest: flag('thinWaterUnderwaterTest', true),
    /** Metres of the sphere swept from the camera up by the same distance to find the water bodies
     *  near it; 1 by default. Takes a finite number of at least 0. @defaultValue 1 */
    thinWaterUnderwaterTraceDistance: nonNegative('thinWaterUnderwaterTraceDistance', 1),
    /** Metres of the sphere at the camera that verifies the camera overlaps a body once it is under
     *  the body's surface; 0.1 by default. Takes a finite number of at least 0. @defaultValue
     *  0.1 */
    thinWaterUnderwaterPreciseTraceDistance: nonNegative(
      'thinWaterUnderwaterPreciseTraceDistance',
      0.1,
    ),
    /** When the water writes its velocity, the vector the temporal pass and the motion blur read of
     *  a pixel: 'depthPrepass' (the default) right after the water's depth is drawn (without the
     *  depth pass, with the shading), 'basePass' with the shading, 'none' never, the pixel then
     *  moving as the surface behind it. Takes one of 'depthPrepass', 'none', 'basePass'.
     *  @defaultValue "depthPrepass" */
    thinWaterVelocityOutputPass: choice(
      'thinWaterVelocityOutputPass',
      'depthPrepass',
      WATER_VELOCITY_PASSES,
    ),
    /** Whether the water programs keep the sun apart from the rest of the water's light, for the
     *  sun's field shadow; true by default. @defaultValue true */
    thinWaterShadersSupportFieldShadow: atOpen(flag('thinWaterShadersSupportFieldShadow', true)),
    /** Whether the sun's light on the water is kept apart and shadowed by the classic
     *  distance-field cascade of the sun (shadowVirtualEnable off), traced on the water's depth and
     *  upsampled over the tiles that hold water; true by default. @defaultValue true */
    thinWaterFieldShadow: flag('thinWaterFieldShadow', true),
    /** Whether the water programs hold the full trace of the sun's shadow that
     *  thinWaterPagedShadowFiltering turns on; false by default. @defaultValue false */
    thinWaterShadersSupportPagedShadowFiltering: atOpen(
      flag('thinWaterShadersSupportPagedShadowFiltering', false),
    ),
    /** Whether the sun's shadow on the water is the full trace the opaque surfaces get, not one
     *  sample of the shadow map; false by default. @defaultValue false */
    thinWaterPagedShadowFiltering: flag('thinWaterPagedShadowFiltering', false),
    /** Whether the clouds shade the sun on the water; false by default. @defaultValue false */
    thinWaterCloudShadow: flag('thinWaterCloudShadow', false),
    ...REFRACTION_RULES,
    /** Whether the waves of the water gather and spread the sun's light on what lies under it, a
     *  pattern that moves with them and leaves the mean light as it is; false by default.
     *  @defaultValue false */
    thinWaterCaustics: flag('thinWaterCaustics', false),
    /** Metres of water past which the light pattern of the waves has faded out, from 0; 12 by
     *  default, 0 draws none. Takes a finite number of at least 0. @defaultValue 12 */
    thinWaterCausticsDepth: nonNegative('thinWaterCausticsDepth', 12),
    /** Whether fine ripples slide over the thin water, on the waves of a mesh whose `waves` is set,
     *  flat on one without: they turn its surface, for its reflection and its refraction, and the
     *  light pattern of `thinWaterCaustics` follows them; false by default. @defaultValue false */
    thinWaterRipples: flag('thinWaterRipples', false),
    /** How steep the fine ripples are: the root mean square of their slope, from 0 (flat) to 1; 0.1
     *  by default. Takes a number from 0 to 1. @defaultValue 0.1 */
    thinWaterRipplesStrength: number('thinWaterRipplesStrength', 0.1, [0, 1]),
    /** Metres across the tile of the fine ripples, from 0.1 to 1000; 5 by default. Takes a number
     *  from 0.1 to 1000. @defaultValue 5 */
    thinWaterRipplesScale: number('thinWaterRipplesScale', 5, [0.1, 1000]),
    /** Metres a second of the water's time the fine ripples slide at, from 0; 0.25 by default, 0
     *  holds them still. Takes a finite number of at least 0. @defaultValue 0.25 */
    thinWaterRipplesSpeed: nonNegative('thinWaterRipplesSpeed', 0.25),
  }))()
/** What the quality levels write of the water's settings: how closely the ray the water bends is followed. `max` writes nothing, the
 *  defaults (`runtime/qualityLevels.ts`). */
export const THIN_WATER_PRESET_LEVELS = {
  smooth: { thinWaterRefractionReads: 4, thinWaterRefractionStride: 24 },
  balanced: { thinWaterRefractionReads: 6, thinWaterRefractionStride: 16 },
  fine: { thinWaterRefractionReads: 8, thinWaterRefractionStride: 10 },
  max: {},
  cinematic: { thinWaterRefractionReads: 24, thinWaterRefractionStride: 3 },
} as const satisfies Readonly<Record<string, Partial<ThinWaterValues>>>

/** The field of one setting of the water. */
export type ThinWaterField = keyof typeof THIN_WATER_RULES
/** The water's settings as a host writes them, by their fields: each its value, or nothing for its
 *  default. */
export type ThinWaterOptions = SettingOptions<typeof THIN_WATER_RULES>

/** The water setting `field` of a runtime's context (`contextReader`): its default where the context
 *  holds none. */
export const readThinWaterSetting = /* @__PURE__ */ contextReader(THIN_WATER_RULES)
/** The water's settings with every field set. */
export type ThinWaterValues = SettingValues<typeof THIN_WATER_RULES>
