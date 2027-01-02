import type {
  HlodWarmupOptions,
  WorldStreamingOptions,
} from '../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { CutOptions } from '../../../sdk-core/src/contracts/cutOptions.ts'
import type { DynamicResolutionOptions } from '../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import type { AnimationOptions } from '../../../sdk-core/src/contracts/animationOptions.ts'
import type { MarksOptions } from '../../../sdk-core/src/contracts/marksOptions.ts'
import type { VehicleSoundsOptions } from '../../../sdk-core/src/contracts/vehicleSoundsOptions.ts'
import type { WindOptions } from '../../../sdk-core/src/contracts/windOptions.ts'
import type { LoadingOptions } from '../../../sdk-core/src/contracts/loadingOptions.ts'
import type { FoliageOptions } from '../../../sdk-core/src/contracts/foliageOptions.ts'
import type { ShadingOptions } from '../../../sdk-core/src/contracts/shadingOptions.ts'
import type { ExposureCurveOptions } from '../../../sdk-core/src/contracts/exposureCurve.ts'
import type { ExposureMeterMaskOptions } from '../../../sdk-core/src/contracts/exposureMeterMask.ts'
import type { ExposureOptions } from '../../../sdk-core/src/contracts/exposureOptions.ts'
import type { TemporalOptions } from '../../../sdk-core/src/contracts/temporalOptions.ts'
import type { HizOptions } from '../../../sdk-core/src/contracts/hizOptions.ts'
import type { LightPatternOptions } from '../../../sdk-core/src/contracts/lightPatternOptions.ts'
import type { LightProfileOptions } from '../../../sdk-core/src/contracts/lightProfileOptions.ts'
import type { OrderIndependentTranslucencyOptions } from '../../../sdk-core/src/contracts/orderIndependentTranslucencyOptions.ts'
import type { SeparateTranslucencyOptions } from '../../../sdk-core/src/contracts/separateTranslucencyOptions.ts'
import type { LightShapeOptions } from '../../../sdk-core/src/contracts/lightShapeOptions.ts'
import type { RectLightAtlasOptions } from '../../../sdk-core/src/contracts/rectLightAtlasOptions.ts'
import type { SimpleLightOptions } from '../../../sdk-core/src/contracts/simpleLightOptions.ts'
import type { BakedLightVolumeOptions } from '../../../sdk-core/src/contracts/bakedLightVolumeOptions.ts'
import type { FieldSkyOcclusionOptions } from '../../../sdk-core/src/contracts/fieldSkyOcclusionOptions.ts'
import type { WorldFieldOptions } from '../../../sdk-core/src/contracts/worldFieldOptions.ts'
import type { SurfaceAtlasOptions } from '../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import type { ShadowOptions } from '../../../sdk-core/src/contracts/shadowOptions.ts'
import type { MotionBlurSettings } from '../../../sdk-core/src/contracts/motionBlurOptions.ts'
import type { DepthOfFieldSettings } from '../../../sdk-core/src/contracts/depthOfFieldRules.ts'
import type { BloomSettings } from '../../../sdk-core/src/contracts/bloomRules.ts'
import type { GaussianBlurSettings } from '../../../sdk-core/src/contracts/gaussianBlurRules.ts'
import type { FilmSettings } from '../../../sdk-core/src/contracts/filmOptions.ts'
import type { ColorGradingSettings } from '../../../sdk-core/src/contracts/colorGradingOptions.ts'
import type { AmbientOcclusionOptions } from '../../../sdk-core/src/contracts/ambientOcclusionOptions.ts'
import type { AmbientCubemapOptions } from '../../../sdk-core/src/contracts/ambientCubemapOptions.ts'
import type { CubeCaptureOptions } from '../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import type { SkyQualityOptions } from '../../../sdk-core/src/modules/sky/engine.ts'
import type { ViewProbeOptions } from '../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { ReflectionOptions } from '../../../sdk-core/src/contracts/reflectionOptions.ts'
import type { VolumetricFogOptions } from '../../../sdk-core/src/contracts/volumetricFogOptions.ts'
import type { LightDataPackingOptions } from '../../../sdk-core/src/contracts/lightDataPackingOptions.ts'
import type { RayTracingOptions } from '../../../sdk-core/src/contracts/rayTracingOptions.ts'
import type { ClosureOptions } from '../../../sdk-core/src/contracts/closureOptions.ts'
import type { MeshFieldTraceOptions } from '../../../sdk-core/src/contracts/meshFieldTraceOptions.ts'
import type { ScreenSpaceTracingOptions } from '../../../sdk-core/src/contracts/screenSpaceTracingOptions.ts'
import type { ThinWaterOptions } from '../../../sdk-core/src/contracts/thinWaterOptions.ts'
import type { SubsurfaceScatteringOptions } from '../../../sdk-core/src/contracts/subsurfaceScatteringOptions.ts'
import type { TranslucentLightVolumeOptions } from '../../../sdk-core/src/contracts/translucentLightVolumeOptions.ts'
import type { TranslucentBounceOptions } from '../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import type { HairStrandsOptions } from '../../../sdk-core/src/contracts/hairStrandsOptions.ts'
import type { MarkedDepthOptions } from '../../../sdk-core/src/contracts/markedDepthOptions.ts'
import type { PostProcessMaterialOptions } from '../../../sdk-core/src/contracts/postProcessMaterialOptions.ts'
import type { DensityVolumeOptions } from '../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import type { PathTracingOptions } from '../../../sdk-core/src/contracts/pathTracingOptions.ts'
import type { SampledLightsOptions } from '../../../sdk-core/src/contracts/sampledLightsOptions.ts'
import type { TessellationOptions } from '../../../sdk-core/src/contracts/tessellationOptions.ts'
import type { TextureFilteringOptions } from '../../../sdk-core/src/contracts/textureFilteringOptions.ts'
import type { RasterOptions } from '../../../sdk-core/src/contracts/rasterOptions.ts'
import type { StreamingOptions } from '../../../sdk-core/src/contracts/streamingOptions.ts'

/**
 * Every setting an option contract of the core gives a world, each by its own fields with its
 * name, default and range (`../../../sdk-core/src/contracts`): what a page names when it creates a
 * world (`WorldOptions`), what its session carries (`MeasuredWorldOptions`) and what an engine is
 * built on (`EngineContext`).
 */
export interface SettingOptions
  extends
    WorldStreamingOptions,
    HlodWarmupOptions,
    CutOptions,
    DynamicResolutionOptions,
    AnimationOptions,
    MarksOptions,
    VehicleSoundsOptions,
    WindOptions,
    LoadingOptions,
    FoliageOptions,
    ShadingOptions,
    ExposureOptions,
    ExposureCurveOptions,
    ExposureMeterMaskOptions,
    TemporalOptions,
    HizOptions,
    LightPatternOptions,
    LightProfileOptions,
    LightShapeOptions,
    OrderIndependentTranslucencyOptions,
    SeparateTranslucencyOptions,
    RectLightAtlasOptions,
    SimpleLightOptions,
    BakedLightVolumeOptions,
    WorldFieldOptions,
    SurfaceAtlasOptions,
    FieldSkyOcclusionOptions,
    ShadowOptions,
    MotionBlurSettings,
    DepthOfFieldSettings,
    BloomSettings,
    GaussianBlurSettings,
    FilmSettings,
    ColorGradingSettings,
    VolumetricFogOptions,
    TranslucentLightVolumeOptions,
    TranslucentBounceOptions,
    SubsurfaceScatteringOptions,
    ThinWaterOptions,
    HairStrandsOptions,
    MarkedDepthOptions,
    PostProcessMaterialOptions,
    DensityVolumeOptions,
    PathTracingOptions,
    SampledLightsOptions,
    TessellationOptions,
    TextureFilteringOptions,
    ViewProbeOptions,
    ReflectionOptions,
    ScreenSpaceTracingOptions,
    LightDataPackingOptions,
    RayTracingOptions,
    ClosureOptions,
    MeshFieldTraceOptions,
    AmbientOcclusionOptions,
    AmbientCubemapOptions,
    CubeCaptureOptions,
    SkyQualityOptions,
    RasterOptions,
    StreamingOptions {}
