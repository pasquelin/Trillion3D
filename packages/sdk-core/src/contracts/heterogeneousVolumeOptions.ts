import {
  ANY_NUMBER,
  contextReader,
  flagSetting as flag,
  gatedFlagSetting as gatedFlag,
  integerSetting as integer,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings that gate the heterogeneous volumes (`../scene/heterogeneousVolume/`):
 * volumes of a sparse texture (`packages/sdk-browser/src/lighting/heterogeneousVolumes/`) whose
 * medium is read by the sample. Run-time settings, as `./settingRules.ts` says; the quality levels
 * write none of them. Each default is the reference's (`HeterogeneousVolumes.cpp:19-48`).
 *
 * `heterogeneousVolumes`, on — whether the volumes are drawn at all (`r.HeterogeneousVolumes`,
 * `HeterogeneousVolumes.cpp:19`). `heterogeneousVolumesAllowed`, on — whether the device profile
 * allows them (`r.HeterogeneousVolumes.Allowed`, `:26`, a scalability switch: a profile turns it
 * off where the volumes are too dear); both must be on (`IsHeterogeneousVolumesEnabled`, `:358`).
 * `heterogeneousVolumesShadows`, off — whether the volumes cast shadows onto the scene
 * (`r.HeterogeneousVolumes.Shadows`, `:33`). `heterogeneousVolumesTranslucency`, off — whether the
 * volumes are composited with the translucent surfaces, the order of the two being the volumes'
 * own (`r.Translucency.HeterogeneousVolumes`, `:40`); off, the volumes are composited after the
 * translucency (`GetHeterogeneousVolumesComposition`, `:403`). The beer shadow map the cast shadows are read from
 * has a face of `…ShadowsResolution` texels a side, 512 (`HeterogeneousVolumesVoxelGridPipeline.cpp:253`), a
 * `…ShadowsPrecision` of 0 (16 bits a channel) or 1 (32 bits, `LiveShadingPipeline.cpp:2427`), rays starting
 * `…ShadowsNearClippingDistance` from a local light, 1 (`LiveShadingPipeline.cpp:152`), and marched by `…ShadowsStepSize`
 * local units, 2 (`VoxelGridPipeline.cpp:260`).
 *
 * `heterogeneousVolumesComposition`, 0 — where the volumes are composited relative to the translucency, 0 before it, 1 after it (`HeterogeneousVolumes.cpp:63`); it counts
 * only while `heterogeneousVolumesTranslucency` is on, else the volumes are composited after the translucency (`GetHeterogeneousVolumesComposition`, `:403`).
 * `heterogeneousVolumesVelocity`, off — whether the pixel where a volume turns opaque writes the velocity of the point it
 * shows, for the temporal pass (`r.HeterogeneousVolumes.Velocity`, `HeterogeneousVolumes.cpp:333`, read `:761`; only at the highest
 * scalability, `LiveShadingPipeline.usf:396`).
 *
 * The live shading pipeline's settings (`r.HeterogeneousVolumes.*`, `HeterogeneousVolumes.cpp`):
 * `…DownsampleFactor`, 1 — the image is rendered at 1 over this many pixels a side, 1 to 8 (`:56`,
 * clamped `:564`) —; `…Jitter`, on — the march's start is jittered by blue noise (`:159`) —;
 * `…MaxStepCount`, 512 (`:166`); `…StepSize`, -1 — the march's step in local units, none (-1) takes
 * the voxel's (`:263`) — and `…ShadowStepSize` (`:228`); `…MaxTraceDistance` and
 * `…MaxShadowTraceDistance`, 30000 (`:173`, `:180`); `…LightingCache`, 2 — 0 none, 1 caches the
 * transmittance, 2 the in-scattering (`:270`) — and its `…DownsampleFactor`, 0 — the volume's
 * resolution over this (0 takes the volume's own, `:287`) —; `…DepthSort`, on (`:296`); the fog
 * applied to the volumes, `…HeightFog` and `…VolumetricFog` on (`:303`, `:310`) and
 * `…FogInscattering` 2 — 0 none, 1 the reference, 2 a linear approximation (`:317`) —;
 * `…IndirectLightingMode`, 0 — 0 none, 1 in the lighting cache, 2 by single scattering (`:138`) — and
 * `…IndirectLighting`, 0, its factor (`:130`, held at 0 or more): the mode counts while the image made a translucency
 * volume (`HeterogeneousVolumesLiveShadingPipeline.cpp:1430`); `…Scalability`, 3 — 0 low, 1 high, 2 higher, 3 cinematic
 * (`LiveShadingPipeline.cpp:77`): below 3 the fog's in-scattering is the linear approximation and the indirect light the
 * lighting cache's (level 2) or none (`LiveShadingPipeline.usf:410-470`);
 * `…UseExistenceMask`, on — a mask, dilated, of the voxels with extinction culls the lighting cache (cinematic scalability) and the occlusion where there is none
 * (`HeterogeneousVolumesLiveShadingPipeline.cpp:137`);
 * `…AmbientOcclusion`, off — whether the indirect light is darkened by an occlusion computed in the volume (`HeterogeneousVolumesAmbientOcclusionPipeline.cpp:23`), at
 * a voxel resolution of the volume's over `…AmbientOcclusionDownsampleFactor`, 4 (`:30`), by `…RayCountX` x `…RayCountY` rays, 4 x 4 (`:37`, `:44`),
 * each marched to `…MaxTraceDistance`, 1000 (`:51`), in at most `…MaxStepCount` steps, 64 (`:58`);
 * the occlusion's rays count 1 to 8 a side (`HeterogeneousVolumesAmbientOcclusionPipeline.cpp:67-71`), its downsample is held to 0.125-32 (`:61`), its
 * farthest ray to `…MaxShadowTraceDistance` (`:76`) and its most steps to `…MaxStepCount` (`:81`);
 * the continuous level of detail, `…CLOD`, on (`HeterogeneousVolumes.cpp:340`), coarsens a volume's lighting cache, its occlusion, its baked grid
 * and its march's steps with its distance, biased by `…CLODBias`, 0 (`:347`); `…VolumeResolutionX`, `…Y`, `…Z`, 0, each override the resolution
 * the preshading, the lighting and the occlusion take from the volume where above 0 (`:200-226`, `GetVolumeResolution` `:594`);
 * the preshading, `…Preshading`, off (`:186`), bakes the volume's material into three 3D textures, its extinction, albedo and emission, before the
 * march reads them in place of the material (`HeterogeneousVolumesPreshadingPipeline.cpp:1642`); `…PreshadingMipLevel`, 0, the level they are
 * read at (`:193`; the levels above 0 are made by the filter the reference writes and never runs, so the setting acts: a fixed reference bug); `…PreshadingPixelFormat`, 2, the texels they keep: 0 the red channel alone, 1 to 3 three or four channels (`Preshading.cpp:21`);
 * `…PreshadingCLOD`, 1, the baked grid's resolution: 0 the volume's, 1 over the level of detail's factor, 2 the lighting cache's (`:1295`);
 * the kinds of light that light the volumes, `…LightDirectional`, `…LightPoint`, `…LightSpot`, `…LightRect`, all
 * on (`HeterogeneousVolumesLiveShadingPipeline.cpp:88-115`, `SupportsLightType` `:189`);
 * the image rendered below the view's size is brought back by `…Upsample`, 2 — 0 off, 1 nearest, 2
 * bilinear (`:73`) —, then smoothed by `…Filter`, 2 — 0 off, 1 bilateral, 2 Gaussian 3x3, 3
 * Gaussian 5x5 (`:83`) — of `…FilterWidth`, 3, the bilateral kernel's width (`:94`, held to 0-11).
 *
 * The voxel grid pipeline's settings (`HeterogeneousVolumesVoxelGridPipeline.cpp:65-360`, `HeterogeneousVolumes.cpp:109`, `:234-260`):
 * `…ShadowsPipeline`, 0 — 0 shades the volumes live for their shadows, 1 builds the voxel grids and traces the shadows through them
 * (`HeterogeneousVolumes.cpp:109`) —; the frustum grid, `…FrustumGrid` on, its `…ShadingRate` 4 pixels, `…NearPlaneDistance` 1,
 * `…FarPlaneDistance` -1 (the volumes' own), `…DepthSliceCount` 512 (`:65-98`); the ortho grid, `…OrthoGrid` on and its
 * `…ShadingRate` 4 (`:107-114`); the grids' cells, `…BottomLevelGridResolution` 4 (held to 1-4, `:155`) with an indirection grid
 * of `…IndirectionGridResolution` 4 (`:204-218`) when `…IndirectionGrid` is on; the smallest voxel, `…MinimumVoxelSizeInFrustum` 0.1
 * and `…MinimumVoxelSizeOutsideFrustum` 100 (`:169-183`); `…FarPlaneAutoTransition` on (`:218`); `…TopLevelBitmask` off (`:225`);
 * `…MajorantGrid` on and `…MajorantGridMax` off (`:232-239`). The sparse voxels, `…SparseVoxel` off, its `…GenerationMipBias` 0
 * (held to 0-10), `…PerTileCulling` off and `…Refinement` off (`HeterogeneousVolumes.cpp:234-260`). The volumetric shadow map built
 * from the grids: `…ShadowsCameraDownsampleFactor` 2, `…ShadowsMaxSampleCount` 8, `…ShadowsAbsoluteErrorThreshold` 0,
 * `…ShadowsRelativeErrorThreshold` 0.05, `…ShadowsUseAvsmCompression` on, `…ShadowsDebugTweak` 0, `…ShadowsShadingRate` 1,
 * `…ShadowsOutOfFrustumShadingRate` 2, `…ShadowsJitter` off (`VoxelGridPipeline.cpp:245-320`).
 * The bottom level's memory, `…OrthoGridMaxBottomLevelMemoryInMegabytes` and `…FrustumGridMaxBottomLevelMemoryInMegabytes`, 128 each (`:130`, `:100`); a region of a
 * bottom level whose extinction hardly varies is stored as one voxel, `…BottomLevelGridHomogeneousAggregation` on, below the relative error
 * `…BottomLevelGridHomogeneousAggregationThreshold`, 0.001 (`:190-197`). The kinds of light that cast a volumetric shadow,
 * `…ShadowsLightDirectional`, `…ShadowsLightPoint`, `…ShadowsLightSpot`, `…ShadowsLightRect`, all on (`:322-361`, `SupportsShadowForLightType`
 * `:557`). `…Debug`, 0 — 1 to 9 replace the volumes' image by the transmittance through the ortho and frustum grids, by one of nine ways of
 * marching them: 1 the walk through the grid (DDA), 2 to 5 by samples (steps, the majorant, the greatest majorant, the majorant walked by DDA),
 * 6 to 9 by tracking (delta, ratio, spectral ratio, the majorant walked by DDA) (`HeterogeneousVolumes.cpp:116`, `:1145`).
 *
 * `…ShadowsType`, 1 — the map the volumes' cast shadows are kept in: 0 the adaptive volumetric shadow map (a list of samples a texel,
 * `HeterogeneousVolumes.cpp:100`), 1 the beer shadow map. `…HardwareRayTracing`, off (`:123`) — with the preshading on, the march
 * visits only the spans of the sparse voxels a ray meets, found in a hierarchy of boxes built over them (no ray tracing hardware is
 * needed: the hierarchy is walked by a compute pass).
 */
export const HETEROGENEOUS_VOLUME_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the heterogeneous volumes (volumes of a sparse texture a scene declares) are drawn;
     *  true by default. @defaultValue true */
    heterogeneousVolumes: flag('heterogeneousVolumes', true),
    /** Whether the device profile allows the heterogeneous volumes; a profile turns it off where
     *  they cost too much, and they are drawn only while this and heterogeneousVolumes are both on
     *  (true by default). @defaultValue true */
    heterogeneousVolumesAllowed: flag('heterogeneousVolumesAllowed', true),
    /** Whether the heterogeneous volumes cast shadows onto the scene; false by default.
     *  @defaultValue false */
    heterogeneousVolumesShadows: flag('heterogeneousVolumesShadows', false),
    /** Whether the heterogeneous volumes are composited with the translucent surfaces, in the order
     *  they ask; off, they are composited after the translucency (false by default). @defaultValue
     *  false */
    heterogeneousVolumesTranslucency: flag('heterogeneousVolumesTranslucency', false),
    /** Whether the pixel where a volume turns opaque writes the velocity of the point it shows, so
     *  the temporal pass follows a moving volume; false by default. @defaultValue false */
    heterogeneousVolumesVelocity: flag('heterogeneousVolumesVelocity', false),
    /** Where the volumes are composited relative to the translucent surfaces when they are
     *  composited with them: 0 before the translucency, 1 after it (0 by default). Takes a whole
     *  number from 0 to 1. @defaultValue 0 */
    heterogeneousVolumesComposition: integer('heterogeneousVolumesComposition', 0, [0, 1]),
    /** The side, in texels, of a face of the beer shadow map the volumes' cast shadows are read
     *  from (512 by default). Takes a whole number from 1 to 4096. @defaultValue 512 */
    heterogeneousVolumesShadowsResolution: integer(
      'heterogeneousVolumesShadowsResolution',
      512,
      [1, 4096],
    ),
    /** The precision of the beer shadow map: 0 sixteen bits a channel, 1 thirty-two (0 by default).
     *  Takes a whole number from 0 to 1. @defaultValue 0 */
    heterogeneousVolumesShadowsPrecision: integer(
      'heterogeneousVolumesShadowsPrecision',
      0,
      [0, 1],
    ),
    /** The distance from a local light at which the rays of its beer shadow map start, in metres (1
     *  by default). Takes a number from 0 to 1000000. @defaultValue 1 */
    heterogeneousVolumesShadowsNearClippingDistance: number(
      'heterogeneousVolumesShadowsNearClippingDistance',
      1,
      [0, 1e6],
    ),
    /** The step, in local units, of the rays that build the beer shadow map (2 by default). Takes a
     *  number from 0.001 to 1000000. @defaultValue 2 */
    heterogeneousVolumesShadowsStepSize: number(
      'heterogeneousVolumesShadowsStepSize',
      2,
      [0.001, 1e6],
    ),
    /** The image of the heterogeneous volumes is rendered at 1 over this many pixels a side, from 1
     *  to 8, and upsampled (1 by default). Takes a whole number from 1 to 8. @defaultValue 1 */
    heterogeneousVolumesDownsampleFactor: integer(
      'heterogeneousVolumesDownsampleFactor',
      1,
      [1, 8],
    ),
    /** Whether the march of a volume starts at a point jittered by blue noise; true by default.
     *  @defaultValue true */
    heterogeneousVolumesJitter: flag('heterogeneousVolumesJitter', true),
    /** The most steps of a march through a volume (512 by default); the step is lengthened where
     *  the volume would take more. Takes a whole number from 1 to 65536. @defaultValue 512 */
    heterogeneousVolumesMaxStepCount: integer('heterogeneousVolumesMaxStepCount', 512, [1, 65536]),
    /** The march's step in the volume's local units; -1, the default, takes the voxel's size times
     *  the volume's step factor. @defaultValue -1 */
    heterogeneousVolumesStepSize: number('heterogeneousVolumesStepSize', -1, ANY_NUMBER),
    /** The step of a shadow ray in local units; -1, the default, takes the voxel's size times the
     *  volume's shadow step factor. @defaultValue -1 */
    heterogeneousVolumesShadowStepSize: number(
      'heterogeneousVolumesShadowStepSize',
      -1,
      ANY_NUMBER,
    ),
    /** The farthest a view ray is marched, in metres (30000 by default). Takes a number from 0 to
     *  1000000000. @defaultValue 30000 */
    heterogeneousVolumesMaxTraceDistance: number(
      'heterogeneousVolumesMaxTraceDistance',
      30000,
      [0, 1e9],
    ),
    /** The farthest a shadow ray is marched, in metres (30000 by default). Takes a number from 0 to
     *  1000000000. @defaultValue 30000 */
    heterogeneousVolumesMaxShadowTraceDistance: number(
      'heterogeneousVolumesMaxShadowTraceDistance',
      30000,
      [0, 1e9],
    ),
    /** What a volume caches before it is marched: 0 nothing, 1 the transmittance toward each light,
     *  2 the in-scattered light (2 by default). Takes a whole number from 0 to 2. @defaultValue
     *  2 */
    heterogeneousVolumesLightingCache: integer('heterogeneousVolumesLightingCache', 2, [0, 2]),
    /** How many times coarser the lighting cache is than the volume's resolution; 0, the default,
     *  takes the volume's own factor. Takes a whole number from 0 to 64. @defaultValue 0 */
    heterogeneousVolumesLightingCacheDownsampleFactor: integer(
      'heterogeneousVolumesLightingCacheDownsampleFactor',
      0,
      [0, 64],
    ),
    /** Whether the volumes are drawn from the nearest to the farthest by the distance of their
     *  centre; true by default. @defaultValue true */
    heterogeneousVolumesDepthSort: flag('heterogeneousVolumesDepthSort', true),
    /** Whether the height fog is applied to the volumes; true by default. @defaultValue true */
    heterogeneousVolumesHeightFog: flag('heterogeneousVolumesHeightFog', true),
    /** Whether the volumetric fog is applied to the volumes; true by default. @defaultValue true */
    heterogeneousVolumesVolumetricFog: flag('heterogeneousVolumesVolumetricFog', true),
    /** How the fog's in-scattering is applied through a volume: 0 not at all, 1 at each step, 2 by
     *  a linear approximation between the two ends of the march (2 by default). Takes a whole
     *  number from 0 to 2. @defaultValue 2 */
    heterogeneousVolumesFogInscattering: integer('heterogeneousVolumesFogInscattering', 2, [0, 2]),
    /** Where the indirect light enters a volume: 0 not at all, 1 in the lighting cache, 2 at each
     *  step (0 by default). Takes a whole number from 0 to 2. @defaultValue 0 */
    heterogeneousVolumesIndirectLightingMode: integer(
      'heterogeneousVolumesIndirectLightingMode',
      0,
      [0, 2],
    ),
    /** The factor on the indirect light of the heterogeneous volumes, 0 or more (0 by default:
     *  none). Takes a number from 0 to 1000000. @defaultValue 0 */
    heterogeneousVolumesIndirectLighting: number(
      'heterogeneousVolumesIndirectLighting',
      0,
      [0, 1e6],
    ),
    /** The scalability of the heterogeneous volumes: 0 low, 1 high, 2 higher, 3 cinematic (3 by
     *  default). Takes a whole number from 0 to 3. @defaultValue 3 */
    heterogeneousVolumesScalability: integer('heterogeneousVolumesScalability', 3, [0, 3]),
    /** Whether the lighting cache and the occlusion of a volume skip the voxels away from any
     *  extinction, found by a dilated mask of where the volume has some; true by default.
     *  @defaultValue true */
    heterogeneousVolumesUseExistenceMask: flag('heterogeneousVolumesUseExistenceMask', true),
    /** Whether the indirect light in a volume is darkened by an occlusion computed in the volume,
     *  from rays marched through it; false by default. @defaultValue false */
    heterogeneousVolumesAmbientOcclusion: flag('heterogeneousVolumesAmbientOcclusion', false),
    /** How many times coarser the occlusion's voxels are than the volume's (4 by default). Takes a
     *  number from 0.125 to 32. @defaultValue 4 */
    heterogeneousVolumesAmbientOcclusionDownsampleFactor: number(
      'heterogeneousVolumesAmbientOcclusionDownsampleFactor',
      4,
      [0.125, 32],
    ),
    /** The rays of the occlusion of a voxel, along the first side of their square (4 by default).
     *  Takes a whole number from 1 to 8. @defaultValue 4 */
    heterogeneousVolumesAmbientOcclusionRayCountX: integer(
      'heterogeneousVolumesAmbientOcclusionRayCountX',
      4,
      [1, 8],
    ),
    /** The rays of the occlusion of a voxel, along the second side of their square (4 by default).
     *  Takes a whole number from 1 to 8. @defaultValue 4 */
    heterogeneousVolumesAmbientOcclusionRayCountY: integer(
      'heterogeneousVolumesAmbientOcclusionRayCountY',
      4,
      [1, 8],
    ),
    /** The farthest an occlusion ray is marched, in metres (1000 by default). Takes a number from 0
     *  to 1000000000. @defaultValue 1000 */
    heterogeneousVolumesAmbientOcclusionMaxTraceDistance: number(
      'heterogeneousVolumesAmbientOcclusionMaxTraceDistance',
      1000,
      [0, 1e9],
    ),
    /** The most steps of an occlusion ray (64 by default). Takes a whole number from 1 to 65536.
     *  @defaultValue 64 */
    heterogeneousVolumesAmbientOcclusionMaxStepCount: integer(
      'heterogeneousVolumesAmbientOcclusionMaxStepCount',
      64,
      [1, 65536],
    ),
    /** Whether a volume's material is baked into three 3D textures (extinction, albedo, emission)
     *  before the march, which then reads the textures in place of the material at each step; false
     *  by default (the material is evaluated at each step). @defaultValue false */
    heterogeneousVolumesPreshading: flag('heterogeneousVolumesPreshading', false),
    /** The level of the baked textures the march reads (0 by default); the baked textures keep the
     *  levels down to it, each filtered from the one above. Takes a whole number from 0 to 10.
     *  @defaultValue 0 */
    heterogeneousVolumesPreshadingMipLevel: integer(
      'heterogeneousVolumesPreshadingMipLevel',
      0,
      [0, 10],
    ),
    /** What the baked textures keep of each texel, a whole number from 0 to 3: 0 the red channel
     *  alone, 1, 2 or 3 the three colour channels (2 by default). Takes a whole number from 0 to 3.
     *  @defaultValue 2 */
    heterogeneousVolumesPreshadingPixelFormat: integer(
      'heterogeneousVolumesPreshadingPixelFormat',
      2,
      [0, 3],
    ),
    /** The resolution of the baked textures: 0 the volume's, 1 the volume's over the continuous
     *  level of detail's factor, 2 the lighting cache's (1 by default). Takes a whole number from 0
     *  to 2. @defaultValue 1 */
    heterogeneousVolumesPreshadingCLOD: integer('heterogeneousVolumesPreshadingCLOD', 1, [0, 2]),
    /** Whether a volume far from the view is given a coarser lighting cache, occlusion, baked grid
     *  and a longer march step, by a continuous level of detail; true by default. @defaultValue
     *  true */
    heterogeneousVolumesCLOD: flag('heterogeneousVolumesCLOD', true),
    /** Added to the continuous level of detail: above 0 coarser, below 0 sharper (0 by default).
     *  @defaultValue 0 */
    heterogeneousVolumesCLODBias: number('heterogeneousVolumesCLODBias', 0, ANY_NUMBER),
    /** Where above 0, the resolution along the first axis the baked textures, the lighting cache
     *  and the occlusion take in place of the volume's (0 by default: the volume's own). Takes a
     *  whole number from 0 to 1024. @defaultValue 0 */
    heterogeneousVolumesVolumeResolutionX: integer(
      'heterogeneousVolumesVolumeResolutionX',
      0,
      [0, 1024],
    ),
    /** Where above 0, the resolution along the second axis the baked textures, the lighting cache
     *  and the occlusion take in place of the volume's (0 by default: the volume's own). Takes a
     *  whole number from 0 to 1024. @defaultValue 0 */
    heterogeneousVolumesVolumeResolutionY: integer(
      'heterogeneousVolumesVolumeResolutionY',
      0,
      [0, 1024],
    ),
    /** Where above 0, the resolution along the third axis the baked textures, the lighting cache
     *  and the occlusion take in place of the volume's (0 by default: the volume's own). Takes a
     *  whole number from 0 to 1024. @defaultValue 0 */
    heterogeneousVolumesVolumeResolutionZ: integer(
      'heterogeneousVolumesVolumeResolutionZ',
      0,
      [0, 1024],
    ),
    /** Whether the directional light lights the heterogeneous volumes; true by default.
     *  @defaultValue true */
    heterogeneousVolumesLightDirectional: flag('heterogeneousVolumesLightDirectional', true),
    /** Whether the point lights light the heterogeneous volumes; true by default. @defaultValue
     *  true */
    heterogeneousVolumesLightPoint: flag('heterogeneousVolumesLightPoint', true),
    /** Whether the spot lights light the heterogeneous volumes; true by default. @defaultValue
     *  true */
    heterogeneousVolumesLightSpot: flag('heterogeneousVolumesLightSpot', true),
    /** Whether the rectangle lights light the heterogeneous volumes; true by default. @defaultValue
     *  true */
    heterogeneousVolumesLightRect: flag('heterogeneousVolumesLightRect', true),
    /** How the image of the volumes, rendered at a lower size, is brought back to the view's: 0 not
     *  at all, 1 nearest pixel, 2 bilinear (2 by default); read only while the downsample factor is
     *  above 1. Takes a whole number from 0 to 2. @defaultValue 2 */
    heterogeneousVolumesUpsample: integer('heterogeneousVolumesUpsample', 2, [0, 2]),
    /** The smoothing applied while upsampling: 0 none, 1 bilateral, 2 Gaussian 3x3, 3 Gaussian 5x5
     *  (2 by default). Takes a whole number from 0 to 3. @defaultValue 2 */
    heterogeneousVolumesFilter: integer('heterogeneousVolumesFilter', 2, [0, 3]),
    /** The width of the bilateral smoothing kernel, in pixels (3 by default). Takes a whole number
     *  from 0 to 11. @defaultValue 3 */
    heterogeneousVolumesFilterWidth: integer('heterogeneousVolumesFilterWidth', 3, [0, 11]),
    /** How the volumes' shadows are made: 0 by shading the volumes live, 1 by building voxel grids
     *  of them and tracing the shadows through the grids (0 by default). Takes a whole number from
     *  0 to 1. @defaultValue 0 */
    heterogeneousVolumesShadowsPipeline: integer('heterogeneousVolumesShadowsPipeline', 0, [0, 1]),
    /** Whether a voxel grid shaped like the view's frustum is built for the volumes; true by
     *  default. @defaultValue true */
    heterogeneousVolumesFrustumGrid: flag('heterogeneousVolumesFrustumGrid', true),
    /** The frustum grid's voxels are this many pixels wide on the screen (4 by default). Takes a
     *  number from 0.1 to 1000000. @defaultValue 4 */
    heterogeneousVolumesFrustumGridShadingRate: number(
      'heterogeneousVolumesFrustumGridShadingRate',
      4,
      [0.1, 1e6],
    ),
    /** The distance of the frustum grid's near plane, in metres (1 by default); a negative one
     *  takes the volumes' own. @defaultValue 1 */
    heterogeneousVolumesFrustumGridNearPlaneDistance: number(
      'heterogeneousVolumesFrustumGridNearPlaneDistance',
      1,
      ANY_NUMBER,
    ),
    /** The distance of the frustum grid's far plane, in metres; -1, the default, takes the volumes'
     *  own. @defaultValue -1 */
    heterogeneousVolumesFrustumGridFarPlaneDistance: number(
      'heterogeneousVolumesFrustumGridFarPlaneDistance',
      -1,
      ANY_NUMBER,
    ),
    /** The depth slices of the frustum grid (512 by default). Takes a whole number from 1 to 65536.
     *  @defaultValue 512 */
    heterogeneousVolumesFrustumGridDepthSliceCount: integer(
      'heterogeneousVolumesFrustumGridDepthSliceCount',
      512,
      [1, 65536],
    ),
    /** Whether an axis-aligned voxel grid is built over the volumes; true by default. @defaultValue
     *  true */
    heterogeneousVolumesOrthoGrid: flag('heterogeneousVolumesOrthoGrid', true),
    /** The ortho grid's voxels are this many pixels wide on the screen (4 by default). Takes a
     *  number from 0.1 to 1000000. @defaultValue 4 */
    heterogeneousVolumesOrthoGridShadingRate: number(
      'heterogeneousVolumesOrthoGridShadingRate',
      4,
      [0.1, 1e6],
    ),
    /** The voxels along a side of one cell of the grids' bottom level, 1 to 4 (4 by default). Takes
     *  a whole number from 1 to 4. @defaultValue 4 */
    heterogeneousVolumesBottomLevelGridResolution: integer(
      'heterogeneousVolumesBottomLevelGridResolution',
      4,
      [1, 4],
    ),
    /** Whether the bottom level of the grids is allocated only where a volume lies, through an
     *  indirection grid; true by default. @defaultValue true */
    heterogeneousVolumesIndirectionGrid: flag('heterogeneousVolumesIndirectionGrid', true),
    /** The cells along a side of one indirection grid, 1 to 4 (4 by default). Takes a whole number
     *  from 1 to 4. @defaultValue 4 */
    heterogeneousVolumesIndirectionGridResolution: integer(
      'heterogeneousVolumesIndirectionGridResolution',
      4,
      [1, 4],
    ),
    /** The smallest voxel, in metres, of the grids inside the view (0.1 by default). Takes a number
     *  from 0.01 to 1000000000. @defaultValue 0.1 */
    heterogeneousVolumesMinimumVoxelSizeInFrustum: number(
      'heterogeneousVolumesMinimumVoxelSizeInFrustum',
      0.1,
      [0.01, 1e9],
    ),
    /** The smallest voxel, in metres, of the grids outside the view (100 by default). Takes a
     *  number from 0.01 to 1000000000. @defaultValue 100 */
    heterogeneousVolumesMinimumVoxelSizeOutsideFrustum: number(
      'heterogeneousVolumesMinimumVoxelSizeOutsideFrustum',
      100,
      [0.01, 1e9],
    ),
    /** Whether the frustum grid's far plane stops where its voxels would be smaller than the
     *  smallest voxel the ortho grid takes over from; true by default. @defaultValue true */
    heterogeneousVolumesFarPlaneAutoTransition: flag(
      'heterogeneousVolumesFarPlaneAutoTransition',
      true,
    ),
    /** Whether a bitmask of the occupied top-level cells speeds up the walk through the grid; false
     *  by default. @defaultValue false */
    heterogeneousVolumesTopLevelBitmask: flag('heterogeneousVolumesTopLevelBitmask', false),
    /** Whether a grid of the greatest extinction of each top-level cell is built to speed up the
     *  tracking through the volumes; true by default. @defaultValue true */
    heterogeneousVolumesMajorantGrid: flag('heterogeneousVolumesMajorantGrid', true),
    /** Whether the greatest extinction of the whole grid is written in the first cell of the
     *  majorant grid; false by default. @defaultValue false */
    heterogeneousVolumesMajorantGridMax: flag('heterogeneousVolumesMajorantGridMax', false),
    /** Whether the volumes are drawn by sparse voxels, the cells of a coarse mip where the volume
     *  has some density; false by default. @defaultValue false */
    heterogeneousVolumesSparseVoxel: flag('heterogeneousVolumesSparseVoxel', false),
    /** The mip level the sparse voxels are made at, 0 to 10 (0 by default). Takes a whole number
     *  from 0 to 10. @defaultValue 0 */
    heterogeneousVolumesSparseVoxelGenerationMipBias: integer(
      'heterogeneousVolumesSparseVoxelGenerationMipBias',
      0,
      [0, 10],
    ),
    /** Whether the sparse voxels are culled per screen tile; false by default. @defaultValue
     *  false */
    heterogeneousVolumesSparseVoxelPerTileCulling: flag(
      'heterogeneousVolumesSparseVoxelPerTileCulling',
      false,
    ),
    /** Whether neighbouring sparse voxels are merged into one of the next coarser mip while all
     *  eight are filled; false by default. @defaultValue false */
    heterogeneousVolumesSparseVoxelRefinement: flag(
      'heterogeneousVolumesSparseVoxelRefinement',
      false,
    ),
    /** The camera's volumetric shadow map is this many times smaller than the view (2 by default).
     *  Takes a whole number from 1 to 16. @defaultValue 2 */
    heterogeneousVolumesShadowsCameraDownsampleFactor: integer(
      'heterogeneousVolumesShadowsCameraDownsampleFactor',
      2,
      [1, 16],
    ),
    /** The most samples a texel of the volumetric shadow map keeps along its ray (8 by default).
     *  Takes a whole number from 1 to 64. @defaultValue 8 */
    heterogeneousVolumesShadowsMaxSampleCount: integer(
      'heterogeneousVolumesShadowsMaxSampleCount',
      8,
      [1, 64],
    ),
    /** The absolute error under which the compression of the volumetric shadow map drops a sample
     *  (0 by default). Takes a number from 0 to 1000000. @defaultValue 0 */
    heterogeneousVolumesShadowsAbsoluteErrorThreshold: number(
      'heterogeneousVolumesShadowsAbsoluteErrorThreshold',
      0,
      [0, 1e6],
    ),
    /** The relative error under which the compression of the volumetric shadow map drops a sample
     *  (0.05 by default). Takes a number from 0 to 1000000. @defaultValue 0.05 */
    heterogeneousVolumesShadowsRelativeErrorThreshold: number(
      'heterogeneousVolumesShadowsRelativeErrorThreshold',
      0.05,
      [0, 1e6],
    ),
    /** Whether the samples of the volumetric shadow map are compressed as they are made; true by
     *  default. @defaultValue true */
    heterogeneousVolumesShadowsUseAvsmCompression: flag(
      'heterogeneousVolumesShadowsUseAvsmCompression',
      true,
    ),
    /** A number the volumetric shadow map's kernels read to try a variant, 0 for none (0 by
     *  default). Takes a whole number from 0 to 1024. @defaultValue 0 */
    heterogeneousVolumesShadowsDebugTweak: integer(
      'heterogeneousVolumesShadowsDebugTweak',
      0,
      [0, 1024],
    ),
    /** The shading rate, in pixels, of the grids built for the shadows inside the view (1 by
     *  default). Takes a number from 0.1 to 1000000. @defaultValue 1 */
    heterogeneousVolumesShadowsShadingRate: number(
      'heterogeneousVolumesShadowsShadingRate',
      1,
      [0.1, 1e6],
    ),
    /** The shading rate, in pixels, of the grids built for the shadows outside the view (2 by
     *  default). Takes a number from 0.1 to 1000000. @defaultValue 2 */
    heterogeneousVolumesShadowsOutOfFrustumShadingRate: number(
      'heterogeneousVolumesShadowsOutOfFrustumShadingRate',
      2,
      [0.1, 1e6],
    ),
    /** Whether the rays that build the volumetric shadow maps start at a jittered point; false by
     *  default. @defaultValue false */
    heterogeneousVolumesShadowsJitter: flag('heterogeneousVolumesShadowsJitter', false),
    /** The memory, in megabytes, the bottom level of the ortho grid may take (128 by default); past
     *  it the cells are left empty. Takes a whole number from 1 to 4096. @defaultValue 128 */
    heterogeneousVolumesOrthoGridMaxBottomLevelMemoryInMegabytes: integer(
      'heterogeneousVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
      128,
      [1, 4096],
    ),
    /** The memory, in megabytes, the bottom level of the frustum grid may take (128 by default);
     *  past it the cells are left empty. Takes a whole number from 1 to 4096. @defaultValue 128 */
    heterogeneousVolumesFrustumGridMaxBottomLevelMemoryInMegabytes: integer(
      'heterogeneousVolumesFrustumGridMaxBottomLevelMemoryInMegabytes',
      128,
      [1, 4096],
    ),
    /** Whether a region of the grids' bottom level whose extinction hardly varies is stored as a
     *  single voxel; true by default. @defaultValue true */
    heterogeneousVolumesBottomLevelGridHomogeneousAggregation: flag(
      'heterogeneousVolumesBottomLevelGridHomogeneousAggregation',
      true,
    ),
    /** The relative error of the extinction under which a region is taken for homogeneous and
     *  aggregated (0.001 by default). Takes a number from 0 to 1000000. @defaultValue 0.001 */
    heterogeneousVolumesBottomLevelGridHomogeneousAggregationThreshold: number(
      'heterogeneousVolumesBottomLevelGridHomogeneousAggregationThreshold',
      0.001,
      [0, 1e6],
    ),
    /** Whether the directional light casts a volumetric shadow from the heterogeneous volumes; true
     *  by default. @defaultValue true */
    heterogeneousVolumesShadowsLightDirectional: flag(
      'heterogeneousVolumesShadowsLightDirectional',
      true,
    ),
    /** Whether the point lights cast a volumetric shadow from the heterogeneous volumes; true by
     *  default. @defaultValue true */
    heterogeneousVolumesShadowsLightPoint: flag('heterogeneousVolumesShadowsLightPoint', true),
    /** Whether the spot lights cast a volumetric shadow from the heterogeneous volumes; true by
     *  default. @defaultValue true */
    heterogeneousVolumesShadowsLightSpot: flag('heterogeneousVolumesShadowsLightSpot', true),
    /** Whether the rectangle lights cast a volumetric shadow from the heterogeneous volumes; true
     *  by default. @defaultValue true */
    heterogeneousVolumesShadowsLightRect: flag('heterogeneousVolumesShadowsLightRect', true),
    /** A whole number from 0 to 9 that replaces the image of the volumes by the transmittance
     *  through the voxel grids (they are built while heterogeneousVolumesShadowsPipeline is 1), 0
     *  for the volumes themselves (0 by default): 1 walks the grid cell by cell, 2 to 5 march it by
     *  samples (steps of a voxel, the majorant, the greatest majorant, the majorant walked cell by
     *  cell), 6 to 9 track it (delta, ratio, spectral ratio, the majorant walked cell by cell).
     *  Takes a whole number from 0 to 9. @defaultValue 0 */
    heterogeneousVolumesDebug: integer('heterogeneousVolumesDebug', 0, [0, 9]),
    /** The map the volumes' cast shadows are kept in: 0 the adaptive volumetric shadow map (a list
     *  of samples along each texel's ray), 1 the beer shadow map (1 by default). Takes a whole
     *  number from 0 to 1. @defaultValue 1 */
    heterogeneousVolumesShadowsType: integer('heterogeneousVolumesShadowsType', 1, [0, 1]),
    /** Whether the march of a preshaded volume visits only the spans of its sparse voxels a ray
     *  meets, found in a hierarchy of boxes (it needs the preshading; no ray tracing hardware is
     *  used); false by default. @defaultValue false */
    heterogeneousVolumesHardwareRayTracing: gatedFlag(
      'heterogeneousVolumesHardwareRayTracing',
      false,
      'rayTracingEnable',
    ),
  }))()
/** The heterogeneous volume setting `field` of a runtime's context (`contextReader`): its default
 *  where the context holds none. */
export const readHeterogeneousVolumeSetting = /* @__PURE__ */ contextReader(
  HETEROGENEOUS_VOLUME_RULES,
)
/** The field of one setting of the heterogeneous volumes. */
export type HeterogeneousVolumeField = keyof typeof HETEROGENEOUS_VOLUME_RULES
/** The heterogeneous volume settings as a host writes them, by their fields. */
export type HeterogeneousVolumeOptions = SettingOptions<typeof HETEROGENEOUS_VOLUME_RULES>
