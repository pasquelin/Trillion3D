import { SHADOW_RAY_COUNT_MAX } from './shadowMapOptions.ts'
import {
  ANY_NUMBER,
  atLeast,
  choiceSetting as choice,
  contextReader,
  countSetting as count,
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/**
 * The run-time settings of the hair strands: curves a scene file carries (the compiler reads them
 * from its curve nodes into the strands section of the manifest, `docs/FORMAT.md`), drawn as
 * ribbons that face the camera, seen through a visibility buffer of several samples a pixel, and
 * shadowed by the shadow maps (the hair pixels mark and read them like a surface) and by a sparse
 * volume of voxels that counts the strands a light's ray crosses. Run-time settings, as
 * `./settingRules.ts` says; the quality levels write none of them. Each default is a new
 * project's.
 *
 * THE SWITCH. `hairStrands`, off: the strands are neither drawn nor shadowed, and a scene that
 * carries curves loads them as it loads any other object. One switch stands for the three that
 * gate the strands of a new project (the feature's presence, the whole hair system, the strands
 * among its forms): the last two are on and add no state of their own, the first is off until a
 * scene asks for the feature, so the switch is off. The hair that is a imprint or a mesh is a
 * surface this engine already draws. The hair module (`world.modules`, `hair`, on by default) is a
 * switch over it, never in its place: off, no strand is drawn whatever it says, nothing in their
 * place, and these settings stay as written; on, it decides.
 *
 * THE VISIBILITY. The strands are drawn into a buffer that holds several samples a pixel.
 * `hairVisibilitySamplesPerPixel` is the most a pixel holds: 2, 4 or 8, a value between rounded up
 * to the next (the samples are at the standard multisample positions of that count);
 * `hairVisibilityComputeRaster` picks who writes them: off, the device's own rasterizer draws the
 * ribbons into a four-sample target, a pass for each four samples; on, a compute raster does, whatever
 * the device's own multisample counts; `hairVisibilityComputeRasterForward`, off, takes the place of both when on (as the
 * reference's one setting holds either mode): no sample is kept, every control point of the strands is lit and a
 * tiled compute raster shades the segments between them into the image (`hairVisibilityComputeRasterNumBinners`
 * workgroups bin the segments in tiles of 32 pixels, up to `hairVisibilityComputeRasterMaxTiles` tiles of 1024 segments,
 * and `hairVisibilityComputeRasterNumRasterizers` workgroups shade them);
 * `hairVisibilityMeanSamplesPerPixel` scales the memory kept for them (0 to 1). A pixel counts
 * as fully covered from `hairVisibilityFullCoverageThreshold`;
 * `hairVisibilitySortByDepth` orders the samples of a pixel by depth and gives them their coverage
 * from the ordered transmittance; `hairVisibilityResolutionScaleAware` scales the strands with the
 * resolution scale;
 * `hairVelocityType` takes the velocity a pixel of strands writes from the velocity of its samples (the nearest, the default, their mean, or the
 * largest); `hairVisibilityWriteVelocityCoverageThreshold` is the share of the pixel the strands cover from which it writes one (0, every pixel
 * with strands), and `hairVelocityThreshold` the velocity, in the reference's pixel unit (a quarter pixel at 1, the default), above which a sample marks its
 * pixel to be resolved at once by the temporal pass, without its history's smear.
 * `hairRenderMarkedDepth`, off, makes the strands write the depth of their nearest sample into a marked depth target of the view (`hairMarkedDepthCoverageThreshold`
 * is the share of a pixel they must cover to write it: 0, every pixel with strands, the default).
 * The compute raster draws the segments binned in tiles of `hairVisibilityComputeRasterTileSize` pixels (the furthest opaque depth of each tile is found first,
 * so that no segment behind a tile is binned; `hairVisibilityComputeRasterNumBinners` workgroups bin, `hairVisibilityComputeRasterNumRasterizers` draw the tiles,
 * `hairVisibilityTileCompaction` merges the partly filled tiles of a cell before they are drawn); `hairVisibilityNaiveRaster` draws them a thread a segment
 * instead (`hairVisibilityComputeRasterNumRasterizersNaive` workgroups walk them); `hairVisibilityClassification` first sorts the segments into the small ones,
 * which the tiles (or the naive raster) draw, and the larger ones, which are drawn a thread a segment (`hairVisibilityNumClassifiers` workgroups sort them).
 * `hairVisibilityCoverageMapping`, off, takes the share of a pixel the strands cover not from the product of what each strand lets through but
 * from their count and their mean width, mapped through a table of the coverage of that many strands of that width placed at random.
 * `hairRasterizationScale` scales the least width a strand is drawn with, in the share of a pixel
 * the samples of the visibility leave it (the width that snaps a strand to a sample of its pixel);
 * `hairStableRasterizationScale`, held to 1 at least, is that scale for a groom drawn stable, whose
 * width then does not follow the samples' share. The samples of a pixel are listed by strand: the
 * settings that would merge those whose depth and tangent are close, set the distance from which the opaque depth is injected into the
 * hair count, and scale the strands drawn for their velocity, come with the pass that reads them.
 *
 * THE STRANDS' MATERIAL. A strand takes the default strand material's colour and roughness: no
 * material a groom names reads the colours and roughness its file may carry. `hairStableRasterization`
 * draws the strands at the stable width (`hairStableRasterizationScale`), `hairScatterSceneLighting`
 * lets them light the scene behind them (the surfaces they cover keep their own surface), and
 * `hairCastContactShadow` lets the surfaces they cover cast contact shadows. The first two are the
 * project's setting; a compile job sets them for a group of a groom (`hairGroups`,
 * `hairGroupsOptions.ts`), the group a job names keeping its own.
 *
 * THE STRANDS OUT OF VIEW. `hairCastShadowWhenOutOfView` keeps a groom that lies outside the
 * camera's frustum in the macro groups, to cast its shadow, when a light that casts reaches it;
 * `hairOutOfViewShadowDistance` is, in metres, how far along a sun's direction the groom's bounds
 * are extended before they are tested against the view.
 *
 * WHERE THE STRANDS GO. `hairStrandsComposition` puts the lit strands on the image after the transparents
 * (`afterTranslucent`, the default), before them (`beforeTranslucent`), or after the separate translucency
 * (`afterSeparateTranslucent`, `afterTranslucentBeforeDepthOfField`); the fog along the way to them is taken in
 * wherever they are put. `hairScatterSceneLighting` lets the strands of a group flagged to scatter the scene's light
 * (`hairGroups`) take it from the lit image instead of the sky's.
 *
 * THE VOXELS. `hairVoxelization` builds the volume the shadow ray crosses; `hairVoxelizationAabbScale`
 * scales the box of a group of strands. `hairVoxelDensityScale` scales the density the strands
 * give a voxel, and `hairVoxelDensityScaleShadow` replaces it for the shadow where it is 0 or
 * more. `hairVoxelDepthBiasScaleShadow` moves the start of the shadow ray toward the light, in
 * voxels. `hairVoxelSteppingScale` (1 to 10) scales the march's step and
 * `hairVoxelSteppingScaleShadow` replaces it for the shadow where it is 0 or more, held to 1 to 10.
 * The transmittance toward a light reads its own: `hairVoxelDensityScaleTransmittance` and
 * `hairVoxelSteppingScaleTransmittance` replace the density and the stepping where they are 0 or more,
 * `hairVoxelDepthBiasScaleTransmittance` moves the start of the ray toward the light, in voxels;
 * the rays traced through the scene's triangles (the ray-traced sky light) read `hairVoxelDensityScaleRaytracing` and `hairVoxelSteppingScaleRaytracing`, which replace the density and
 * the stepping where they are 0 or more (below 0, the default -1, the global scales stand; the stepping held to 1 to 10);
 * `hairTransmittanceSuperSampling` takes eight rays a sample, `hairTransmittanceMipTraversal` marches
 * through the levels of the pages. A light that casts hair deep shadows (`castHairDeepShadow`, off) is
 * drawn into an atlas of `hairDeepShadowResolution` texels a side (tiles of `hairDeepShadowMinResolution`
 * at least), its frustum held to `hairDeepShadowMaxFrustumAngle` degrees and its box scaled by
 * `hairDeepShadowAabbScale`, the strands at the width `hairShadowRasterizationScale` snaps them to;
 * `hairDeepShadowKernelType` (0 none, 1 2x2, 2 6x6, 3 soft with `hairDeepShadowKernelAperture` degrees, 4 none)
 * filters the layers, `hairDeepShadowDensityScale` scales their count and `hairDeepShadowDepthBiasScale`
 * biases their depth. The shadow the strands cast on the surfaces, in the classic shadow mode, is filtered by `hairDeepShadowMaskKernelType`
 * (0 a 2x2 filter, 1 a 4x4 one, 2 and 3 Gaussians of 8 and 16 taps, 4 a Gaussian of 8 taps on the hair count of the layers, the default) and, when the voxels give it, its rays
 * are jittered by `hairDeepShadowRandomType` (0 the interleaved gradient noise, 1 the same with the second pair, 2 the blue noise, the default); it reads
 * the voxel densities and stepping of the shadow (`hairVoxelDensityScaleShadow`, `hairVoxelSteppingScaleShadow`) and the bias `hairVoxelDepthBiasScaleShadow`. `hairVoxelForceTransmittanceAndShadow` takes the transmittance and the shadow
 * from the voxels alone, no deep shadow drawn.
 * The volume is a grid of pages of `hairVoxelPageResolution` voxels a side (rounded up to a power of
 * two), `hairVoxelPageCountPerDim` of them a side, each voxel `hairVoxelWorldSize` centimetres
 * wide at least and as many pixels `hairVoxelSizeInPixel` says; `hairVoxelAdaptive` follows the
 * pages the view needs (`hairVoxelAdaptiveCorrectionSpeed`, `hairVoxelAdaptiveCorrectionThreshold`),
 * `hairVoxelGpuDriven` allocates them on the GPU with page indices of
 * `hairVoxelGpuDrivenMinPageIndexResolution` and `hairVoxelGpuDrivenMaxPageIndexResolution` a side,
 * and `hairVoxelInvalidateEmptyPageIndex` leaves the empty ones out. `hairVoxelInjectOpaqueDepth`
 * writes the opaque surface into the volume as an occluder, `hairVoxelInjectOpaqueBiasCount` voxels
 * under it and `hairVoxelInjectOpaqueMarkCount` voxels deep. `hairVoxelJitter` is how the
 * voxelization and the march are jittered.
 *
 * THE ENVIRONMENT'S LIGHT. `hairEnvironmentIntegration` is how the strands take it: `sh`, the default, the sky's diffuse light weighed by the fibre's response (or, with
 * the bounce, the probe cache's along the direction the fibre is seen from); `adhoc`, the reflected direction and the fibre's multiple scattering gathered from
 * the cache or the sky, the hair on the way counted in the voxels; `uniform`, directions spread evenly over the sphere, each weighed by the fibre's response and the voxels' visibility.
 * `hairSkyLightingSampleCount` is the directions a point casts, `hairSkyLightingDistanceThreshold` the centimetres the voxels are searched,
 * `hairSkyLightingScreenTraceOcclusion` whether the screen occludes the directions (`uniform`, and `sh` with the cache), and
 * `hairVoxelDensityScaleEnvironment` (the voxel density where below 0) the density the strands give a voxel there.
 *
 * THE SKY'S OCCLUSION. `hairSkyAO` lets the strands darken the ambient occlusion of the surfaces about them: `hairSkyAOSampleCount` rays
 * a pixel are marched through the voxels as far as `hairSkyAODistanceThreshold` centimetres, with the density `hairVoxelDensityScaleAO` (the
 * voxel density where it is below 0), the stepping `hairVoxelSteppingScaleEnvironment` (the voxel stepping where below 0) and the start of the
 * rays moved `hairVoxelDepthBiasScaleEnvironment` voxels along them.
 *
 * THE SHADOW RAYS. `shadowMarchSamplesPerRayHair` is the rays a pixel of the strands casts toward a
 * light, held to the number the light casts.
 *
 * THE G-BUFFER. `hairWriteGBufferData` writes the strands into the surfaces after they are laid on the image, for the passes that read the
 * surfaces next: 0 nothing, 1 (the default) a placeholder (the strand's tangent as the normal, the hair shading model), 2 the surface's
 * normal and roughness from the strands' samples, 3 the whole surface (base colour too) and the depth of the nearest strand.
 *
 * THE DEBUG VIEWS. The diagnostic views `hair-light-bounds`, `hair-deep-opacity-maps`, `hair-macro-group-screen-rect` and
 * `hair-voxels-density` draw over the image. `hairCastShadowWhenOutOfViewDebug` draws, whatever the view, how a directional light's shadow
 * culls the grooms (the view frustum in blue, the light's bound in purple, each groom's box in the light's space green where it reaches
 * the frustum and yellow where it does not, and in the world in red). `hairDeepShadowDebugIndex` is the deep shadow drawn by
 * `hair-deep-opacity-maps` and `hairDeepShadowDebugScale` the divisor of its layers' values; `hairDeepShadowDebugMacroBounds` and
 * `hairDeepShadowDebugShadowBounds` draw the macro groups' boxes and the deep shadows' frusta in the views of the light bounds and of the
 * deep shadows. `hair-voxels-density` marches the volume with the linear or the mip traversal (`hairVoxelDebugTraversal`), draws the voxels
 * (`hairVoxelDebugDrawVoxels`) or the pages that hold some (`hairVoxelDebugDrawPages`), at the level `hairVoxelDebugForcedMip` where it is
 * 0 or more.
 */

/** How the strands integrate the environment's light, the default first. */
const ENVIRONMENT_INTEGRATIONS = ['sh', 'adhoc', 'uniform'] as const

/** Where the strands are laid on the image, the default first: after the transparents drawn in the lit image, before the transparents, after the
 *  separate translucency, or after the transparents but before the translucency composed after the depth of field. */
const COMPOSITIONS = [
  'afterTranslucent',
  'beforeTranslucent',
  'afterSeparateTranslucent',
  'afterTranslucentBeforeDepthOfField',
] as const

/** How the velocity of a pixel is taken from its strands' samples, the default first: that of the nearest sample, the mean of the
 *  samples', or the largest of them. */
const VELOCITY_TYPES = ['closest', 'average', 'max'] as const

/** How the voxelization and the march are jittered, the default first. */
const VOXEL_JITTERS = ['randomized', 'none', 'constant'] as const

/** The settings of the strands' visibility, their raster and their composition. */
const visibilityRules = () =>
  rulesOf({
    /** Whether the hair strands (the curves a scene file carries) are drawn and shadowed; false by
     *  default, a new project having the feature off. @defaultValue false */
    hairStrands: flag('hairStrands', false),
    /** Samples a pixel of the strands visibility buffer holds, a whole number from 2 to 8: 2, 4 or
     *  8, a value between taken as the next one up (8 by default). Takes a whole number from 2 to
     *  8. @defaultValue 8 */
    hairVisibilitySamplesPerPixel: integer('hairVisibilitySamplesPerPixel', 8, [2, 8]),
    /** Scale from 0 to 1 on the samples kept for the strands visibility buffer, to limit its memory
     *  (0.75 by default). Takes a number from 0 to 1. @defaultValue 0.75 */
    hairVisibilityMeanSamplesPerPixel: number('hairVisibilityMeanSamplesPerPixel', 0.75, [0, 1]),
    /** Coverage from 0.1 to 1 from which a pixel counts as fully covered by strands (0.98 by
     *  default). Takes a number from 0.1 to 1. @defaultValue 0.98 */
    hairVisibilityFullCoverageThreshold: number(
      'hairVisibilityFullCoverageThreshold',
      0.98,
      [0.1, 1],
    ),
    /** Whether the samples of a pixel are sorted by depth and given their coverage from the ordered
     *  transmittance; false by default. @defaultValue false */
    hairVisibilitySortByDepth: flag('hairVisibilitySortByDepth', false),
    /** Whether the strands are scaled with the resolution scale of the view; true by default.
     *  @defaultValue true */
    hairVisibilityResolutionScaleAware: flag('hairVisibilityResolutionScaleAware', true),
    /** Whether the samples of the visibility are written by a compute raster (the segments binned
     *  in tiles of the image, each tile drawn by a group of threads; hairVisibilityNaiveRaster
     *  draws a thread a segment instead) instead of the device rasterizer drawing the ribbons into
     *  a four-sample target, a pass for each four samples; false by default. @defaultValue false */
    hairVisibilityComputeRaster: flag('hairVisibilityComputeRaster', false),
    /** Whether the strands are drawn by the forward compute raster instead of the visibility
     *  buffer: every control point of the strands is lit once, then a tiled compute raster bins the
     *  segments between the points in tiles of 32 pixels, sorts them front to back and shades them,
     *  blending the lit points' colours along each segment, straight into the image. @defaultValue
     *  false */
    hairVisibilityComputeRasterForward: flag('hairVisibilityComputeRasterForward', false),
    /** Workgroups that bin the segments of the compute rasters (the visibility's and the forward
     *  one) into tiles, from 1 to 256 (32 by default). Takes a whole number from 1 to 256.
     *  @defaultValue 32 */
    hairVisibilityComputeRasterNumBinners: integer(
      'hairVisibilityComputeRasterNumBinners',
      32,
      [1, 256],
    ),
    /** Workgroups that draw or shade the binned tiles of the compute rasters (the visibility's and
     *  the forward one), from 1 to 1024 (256 by default); each takes tile after tile until none is
     *  left. Takes a whole number from 1 to 1024. @defaultValue 256 */
    hairVisibilityComputeRasterNumRasterizers: integer(
      'hairVisibilityComputeRasterNumRasterizers',
      256,
      [1, 1024],
    ),
    /** Most tiles the compute rasters keep (1024 segments each for the forward one, 256 for the
     *  visibility's), from 1024 to 262144 (65536 by default); a device whose storage binding holds
     *  fewer takes the most it holds. Takes a whole number from 1024 to 262144. @defaultValue
     *  65536 */
    hairVisibilityComputeRasterMaxTiles: integer(
      'hairVisibilityComputeRasterMaxTiles',
      65536,
      [1024, 262144],
    ),
    /** Whether the compute raster draws the segments a thread a segment, the ribbons that span more
     *  than a tile shared by a group of threads, instead of binning them into tiles first; false by
     *  default (the segments are binned). @defaultValue false */
    hairVisibilityNaiveRaster: flag('hairVisibilityNaiveRaster', false),
    /** Whether the tiles the binners made in the same cell of the image, most of them partly
     *  filled, are merged into full tiles before they are drawn; false by default. @defaultValue
     *  false */
    hairVisibilityTileCompaction: flag('hairVisibilityTileCompaction', false),
    /** Whether the compute raster first sorts the segments into the small ones (the tiles, or with
     *  hairVisibilityNaiveRaster the thread-a-segment raster, draw them) and the larger ones (drawn
     *  a thread a segment, the largest shared by a group of threads); false by default.
     *  @defaultValue false */
    hairVisibilityClassification: flag('hairVisibilityClassification', false),
    /** Side in pixels, from 8 to 32, of the tiles the compute raster bins the segments into (32 by
     *  default); rounded down to a power of two. Takes a whole number from 8 to 32. @defaultValue
     *  32 */
    hairVisibilityComputeRasterTileSize: integer(
      'hairVisibilityComputeRasterTileSize',
      32,
      [8, 32],
    ),
    /** Workgroups that sort the segments of the compute raster's classification, from 1 to 256 (32
     *  by default). Takes a whole number from 1 to 256. @defaultValue 32 */
    hairVisibilityNumClassifiers: integer('hairVisibilityNumClassifiers', 32, [1, 256]),
    /** Workgroups of the thread-a-segment compute raster, from 1 to 1024 (256 by default); each
     *  takes batch after batch of segments until none is left. Takes a whole number from 1 to 1024.
     *  @defaultValue 256 */
    hairVisibilityComputeRasterNumRasterizersNaive: integer(
      'hairVisibilityComputeRasterNumRasterizersNaive',
      256,
      [1, 1024],
    ),
    /** Whether the share of a pixel the strands cover comes from their count and their mean width,
     *  mapped through a table of the coverage of that many strands of that width placed at random,
     *  instead of the product of what each strand lets through; false by default. @defaultValue
     *  false */
    hairVisibilityCoverageMapping: flag('hairVisibilityCoverageMapping', false),
    /** How a pixel of strands takes its velocity from the velocity of its samples (closest, average
     *  or max): the nearest sample's, the mean of the samples', or the largest of them; closest by
     *  default. Takes one of 'closest', 'average', 'max'. @defaultValue "closest" */
    hairVelocityType: choice('hairVelocityType', 'closest', VELOCITY_TYPES),
    /** Velocity, from 0 to 512, in the reference's pixel unit (a quarter pixel at 1: the unit is
     *  one half over the smaller side of the image in the screen's -1 to 1 span), above which a
     *  sample of strands marks its pixel to be resolved at once by the temporal pass, which keeps
     *  no history of it, sharper but noisier (1 by default). Takes a whole number from 0 to 512.
     *  @defaultValue 1 */
    hairVelocityThreshold: integer('hairVelocityThreshold', 1, [0, 512]),
    /** Share of a pixel, from 0 to 1, the strands must cover for the pixel to write the strands'
     *  velocity over the surface's; 0 by default, every pixel with strands. Takes a number from 0
     *  to 1. @defaultValue 0 */
    hairVisibilityWriteVelocityCoverageThreshold: number(
      'hairVisibilityWriteVelocityCoverageThreshold',
      0,
      [0, 1],
    ),
    /** Whether the strands are drawn at the stable width (hairStableRasterizationScale) rather than
     *  the width that follows the samples of a pixel; false by default, and set for a group of a
     *  groom by the compile job hairGroups. @defaultValue false */
    hairStableRasterization: flag('hairStableRasterization', false),
    /** Whether the strands that scatter the scene's light take it from the lit image, weighed by
     *  the average forward scattering of the fibre, in place of the sky's; the surfaces they cover
     *  keep their own meanwhile. @defaultValue false */
    hairScatterSceneLighting: flag('hairScatterSceneLighting', false),
    /** Where the lit strands are laid on the image: 'afterTranslucent' (default) after the
     *  transparents drawn in the lit image, 'beforeTranslucent' before them,
     *  'afterSeparateTranslucent' and 'afterTranslucentBeforeDepthOfField' after them too (the
     *  separate translucency is composed after the depth of field). Takes one of
     *  'afterTranslucent', 'beforeTranslucent', 'afterSeparateTranslucent',
     *  'afterTranslucentBeforeDepthOfField'. @defaultValue "afterTranslucent" */
    hairStrandsComposition: choice('hairStrandsComposition', 'afterTranslucent', COMPOSITIONS),
    /** Whether the surfaces the strands cover cast contact shadows; true by default. @defaultValue
     *  true */
    hairCastContactShadow: flag('hairCastContactShadow', true),
    /** Whether the strands render marked depth: the depth of their first sample of a pixel is
     *  written into a marked depth target of the view, which stays 0 where there is none; false by
     *  default. @defaultValue false */
    hairRenderMarkedDepth: flag('hairRenderMarkedDepth', false),
    /** Whether the curve raster pipeline runs: the strands' curves are cut into segments, binned
     *  into tiles of 32 pixels by the depth of the scene in each tile, and compacted into depth
     *  slices for a software raster; false by default, experimental. @defaultValue false */
    renderCurve: flag('renderCurve', false),
    /** Whether the curve raster runs its software path, which bins and compacts the segments (true
     *  by default); the device has no mesh shader, so there is no hardware path, and with this off
     *  the pipeline does nothing. @defaultValue true */
    renderCurveSwRaster: flag('renderCurveSwRaster', true),
    /** Binners the binning pass of the curve raster uses, from 1 to 256: each bins the segments of
     *  its own share of the clusters and has its own layers of counts (32 by default). Takes a
     *  whole number from 1 to 256. @defaultValue 32 */
    renderCurveRasterNumBinners: integer('renderCurveRasterNumBinners', 32, [1, 256]),
    /** Rasterizers the raster pass of the curve raster uses, from 1 to 1024 (256 by default). Takes
     *  a whole number from 1 to 1024. @defaultValue 256 */
    renderCurveRasterNumRasterizers: integer('renderCurveRasterNumRasterizers', 256, [1, 1024]),
    /** Coverage, from 0 to 1, under which a raster step of the curve raster stops: a pixel that
     *  lets through less than this is done (0.05 by default). Takes a number from 0 to 1.
     *  @defaultValue 0.05 */
    renderCurveRasterMinCoverage: number('renderCurveRasterMinCoverage', 0.05, [0, 1]),
    /** Share of a pixel, from 0 to 1, the strands must cover for it to write the marked depth (0 by
     *  default, every pixel with strands). Takes a number from 0 to 1. @defaultValue 0 */
    hairMarkedDepthCoverageThreshold: number('hairMarkedDepthCoverageThreshold', 0, [0, 1]),
    /** Scale, from 0, on the least width a strand is drawn with, in the share of a pixel the
     *  samples of the visibility buffer leave it: it snaps a strand to the samples of its pixel
     *  (0.5 by default). Takes a finite number of at least 0. @defaultValue 0.5 */
    hairRasterizationScale: nonNegative('hairRasterizationScale', 0.5),
    /** Scale, from 0, on the least width a strand is drawn with in the deep shadow views; 0 takes
     *  hairRasterizationScale (1 by default). Takes a finite number of at least 0. @defaultValue
     *  1 */
    hairShadowRasterizationScale: nonNegative('hairShadowRasterizationScale', 1),
    /** Scale, from 1, on the least width of a groom drawn stable, whose width does not follow the
     *  samples' share of a pixel (1 by default). Takes a number of at least 1. @defaultValue 1 */
    hairStableRasterizationScale: number('hairStableRasterizationScale', 1, atLeast(1)),
    /** Whether a groom outside the camera's frustum still takes part in the macro groups, so that
     *  its shadow stays on what the camera sees, when a light that casts reaches it; true by
     *  default. @defaultValue true */
    hairCastShadowWhenOutOfView: flag('hairCastShadowWhenOutOfView', true),
    /** Metres, from 0: how far along a sun's direction the bounds of a groom outside the view are
     *  extended before they are tested against the view, to find the grooms whose shadow falls into
     *  it (20 by default). Takes a finite number of at least 0. @defaultValue 20 */
    hairOutOfViewShadowDistance: nonNegative('hairOutOfViewShadowDistance', 20),
  })

/** The settings of the voxel volume and of the strands' lighting of the environment. */
const volumeRules = () =>
  rulesOf({
    /** Whether the strands are voxelized into the volume a light ray crosses to count the strands
     *  in its way; true by default. @defaultValue true */
    hairVoxelization: flag('hairVoxelization', true),
    /** Scale from 0.01 to 10 on the box of a group of strands the voxels are allocated in (1 by
     *  default). Takes a number from 0.01 to 10. @defaultValue 1 */
    hairVoxelizationAabbScale: number('hairVoxelizationAabbScale', 1, [0.01, 10]),
    /** Scale, from 0, on the density the strands give a voxel (2 by default). Takes a finite number
     *  of at least 0. @defaultValue 2 */
    hairVoxelDensityScale: nonNegative('hairVoxelDensityScale', 2),
    /** Scale on the density for the shadow: 0 or more replaces hairVoxelDensityScale, below 0 (-1
     *  by default) leaves it. @defaultValue -1 */
    hairVoxelDensityScaleShadow: number('hairVoxelDensityScaleShadow', -1, ANY_NUMBER),
    /** Voxels, from 0: the start of a shadow ray is moved this far toward the light (2 by default).
     *  Takes a finite number of at least 0. @defaultValue 2 */
    hairVoxelDepthBiasScaleShadow: nonNegative('hairVoxelDepthBiasScaleShadow', 2),
    /** Scale from 1 to 10 on the step of the march through the voxels (1.15 by default). Takes a
     *  number from 1 to 10. @defaultValue 1.15 */
    hairVoxelSteppingScale: number('hairVoxelSteppingScale', 1.15, [1, 10]),
    /** Scale on the march's step for the shadow: 0 or more, held to 1 to 10, replaces
     *  hairVoxelSteppingScale; below 0 (-1 by default) leaves it. @defaultValue -1 */
    hairVoxelSteppingScaleShadow: number('hairVoxelSteppingScaleShadow', -1, ANY_NUMBER),
    /** Scale on the density for the transmittance toward a light: 0 or more replaces
     *  hairVoxelDensityScale, below 0 (-1 by default) leaves it. @defaultValue -1 */
    hairVoxelDensityScaleTransmittance: number(
      'hairVoxelDensityScaleTransmittance',
      -1,
      ANY_NUMBER,
    ),
    /** Voxels, from 0: the start of a transmittance ray is moved this far toward the light (3 by
     *  default). Takes a finite number of at least 0. @defaultValue 3 */
    hairVoxelDepthBiasScaleTransmittance: nonNegative('hairVoxelDepthBiasScaleTransmittance', 3),
    /** Scale on the march's step for the transmittance: 0 or more, held to 1 to 10, replaces
     *  hairVoxelSteppingScale; below 0 (-1 by default) leaves it. @defaultValue -1 */
    hairVoxelSteppingScaleTransmittance: number(
      'hairVoxelSteppingScaleTransmittance',
      -1,
      ANY_NUMBER,
    ),
    /** Scale of the density the strands give a voxel when the occlusion of the surfaces about them
     *  is traced; below 0 (-1 by default) the voxel density scale (hairVoxelDensityScale) is used.
     *  @defaultValue -1 */
    hairVoxelDensityScaleAO: number('hairVoxelDensityScaleAO', -1, ANY_NUMBER),
    /** Scale of the density the strands give a voxel when the rays traced through the scene's
     *  triangles (the ray-traced sky light) march it; below 0 (-1 by default) the voxel density
     *  scale (hairVoxelDensityScale) is used. @defaultValue -1 */
    hairVoxelDensityScaleRaytracing: number('hairVoxelDensityScaleRaytracing', -1, ANY_NUMBER),
    /** Scale of the march's step for the rays traced through the scene's triangles, held to 1 to
     *  10; below 0 (-1 by default) the voxel stepping scale (hairVoxelSteppingScale) is used.
     *  @defaultValue -1 */
    hairVoxelSteppingScaleRaytracing: number('hairVoxelSteppingScaleRaytracing', -1, ANY_NUMBER),
    /** Voxels, from 0, by which the start of the rays that trace the strands' occlusion is moved
     *  along them (1.8 by default). Takes a finite number of at least 0. @defaultValue 1.8 */
    hairVoxelDepthBiasScaleEnvironment: nonNegative('hairVoxelDepthBiasScaleEnvironment', 1.8),
    /** Scale of the march's step for the rays that trace the strands' occlusion, held to 1 to 10;
     *  below 0 (-1 by default) the voxel stepping scale (hairVoxelSteppingScale) is used.
     *  @defaultValue -1 */
    hairVoxelSteppingScaleEnvironment: number('hairVoxelSteppingScaleEnvironment', -1, ANY_NUMBER),
    /** How the strands take the environment's light: 'sh' (default) the sky's diffuse light weighed
     *  by the fibre's response, or the probe cache's along the direction the fibre is seen from
     *  when the world is lit by probes; 'adhoc' the reflected direction and the fibre's multiple
     *  scattering gathered from the cache or the sky, the hair on the way counted in the voxels;
     *  'uniform' directions spread evenly over the sphere, each weighed by the fibre's response and
     *  the voxels' visibility. Takes one of 'sh', 'adhoc', 'uniform'. @defaultValue "sh" */
    hairEnvironmentIntegration: choice(
      'hairEnvironmentIntegration',
      'sh',
      ENVIRONMENT_INTEGRATIONS,
    ),
    /** Directions, a whole number from 1, a point of the strands casts for the 'adhoc' and
     *  'uniform' integrations (16 by default). Takes a whole number from 1 to 256. @defaultValue
     *  16 */
    hairSkyLightingSampleCount: integer('hairSkyLightingSampleCount', 16, [1, 256]),
    /** Centimetres, from 1, the voxels are searched for hair on the way of the environment's
     *  directions (10 by default). Takes a number of at least 1. @defaultValue 10 */
    hairSkyLightingDistanceThreshold: number('hairSkyLightingDistanceThreshold', 10, atLeast(1)),
    /** Whether the screen occludes the directions the environment light is gathered from (a short
     *  trace through the depth pyramid); false by default. @defaultValue false */
    hairSkyLightingScreenTraceOcclusion: flag('hairSkyLightingScreenTraceOcclusion', false),
    /** Scale of the density the strands give a voxel when the environment's light is traced; below
     *  0 (-1 by default) the voxel density scale (hairVoxelDensityScale) is used. @defaultValue
     *  -1 */
    hairVoxelDensityScaleEnvironment: number('hairVoxelDensityScaleEnvironment', -1, ANY_NUMBER),
  })

/** The settings of the sky occlusion, the fibre's table, the deep shadows and the volume's pages. */
const lightRules = () =>
  rulesOf({
    /** Whether the strands darken the ambient occlusion of the surfaces about them (a skin under
     *  hair gets darker); true by default. @defaultValue true */
    hairSkyAO: flag('hairSkyAO', true),
    /** Rays, a whole number from 1, a pixel casts through the voxels to find the occlusion the
     *  strands give a surface (4 by default). Takes a whole number from 1 to 256. @defaultValue
     *  4 */
    hairSkyAOSampleCount: integer('hairSkyAOSampleCount', 4, [1, 256]),
    /** Centimetres, from 1, the occlusion rays of the strands are marched for (10 by default).
     *  Takes a number of at least 1. @defaultValue 10 */
    hairSkyAODistanceThreshold: number('hairSkyAODistanceThreshold', 10, atLeast(1)),
    /** Whether the transmittance toward a light takes eight rays a sample instead of one: slower,
     *  cleaner; false by default. @defaultValue false */
    hairTransmittanceSuperSampling: flag('hairTransmittanceSuperSampling', false),
    /** Whether the transmittance ray marches through the levels of the voxel pages, taking larger
     *  steps as it goes: faster; true by default. @defaultValue true */
    hairTransmittanceMipTraversal: flag('hairTransmittanceMipTraversal', true),
    /** Whether the transmittance and the shadow of the strands come from the voxel volume alone, no
     *  deep shadow drawn even for a light that casts one; false by default. @defaultValue false */
    hairVoxelForceTransmittanceAndShadow: flag('hairVoxelForceTransmittanceAndShadow', false),
    /** Slices of the table of the fibre's average scattering along the angle of the light (64 by
     *  default). Takes a whole number of at least 1. @defaultValue 64 */
    hairLutIncidentAngleCount: count('hairLutIncidentAngleCount', 64, 1),
    /** Slices of the table along the roughness (64 by default). Takes a whole number of at least 1.
     *  @defaultValue 64 */
    hairLutRoughnessCount: count('hairLutRoughnessCount', 64, 1),
    /** Slices of the table along the absorption, taken down to a square number (16 by default).
     *  Takes a whole number of at least 1. @defaultValue 16 */
    hairLutAbsorptionCount: count('hairLutAbsorptionCount', 16, 1),
    /** Multiplier on the samples that make the table (1 by default); more is slower to make and
     *  cleaner. Takes a whole number of at least 1. @defaultValue 1 */
    hairLutSampleCountScale: count('hairLutSampleCountScale', 1, 1),
    /** Whether the strands reflect light off their surface (the R lobe); true by default.
     *  @defaultValue true */
    hairComponentR: flag('hairComponentR', true),
    /** Whether the strands let light through (the TT lobe); true by default. @defaultValue true */
    hairComponentTT: flag('hairComponentTT', true),
    /** Whether the strands reflect light inside (the TRT lobe); true by default. @defaultValue
     *  true */
    hairComponentTRT: flag('hairComponentTRT', true),
    /** Whether the light that returns from the hair behind a strand is added (local scattering);
     *  true by default. @defaultValue true */
    hairComponentLocalScattering: flag('hairComponentLocalScattering', true),
    /** Whether the light is dimmed by the hair it crosses (global scattering); true by default.
     *  @defaultValue true */
    hairComponentGlobalScattering: flag('hairComponentGlobalScattering', true),
    /** Whether the strands use the second model of the transmission through the fibre; false by
     *  default. @defaultValue false */
    hairComponentTTModel: flag('hairComponentTTModel', false),
    /** Texels a side of the atlas the deep shadows of the lights are drawn into (2048 by default).
     *  Takes a whole number from 64 to 8192. @defaultValue 2048 */
    hairDeepShadowResolution: integer('hairDeepShadowResolution', 2048, [64, 8192]),
    /** Texels a side of the smallest tile of the deep shadow atlas, from 16 (64 by default). Takes
     *  a whole number from 16 to 8192. @defaultValue 64 */
    hairDeepShadowMinResolution: integer('hairDeepShadowMinResolution', 64, [16, 8192]),
    /** Degrees, from 10 to 170: the widest frustum a deep shadow of a local light is drawn with, so
     *  that it is not deformed (90 by default). Takes a number from 10 to 170. @defaultValue 90 */
    hairDeepShadowMaxFrustumAngle: number('hairDeepShadowMaxFrustumAngle', 90, [10, 170]),
    /** Scale, from 0, on the box of a group of strands a deep shadow frames (1 by default). Takes a
     *  finite number of at least 0. @defaultValue 1 */
    hairDeepShadowAabbScale: nonNegative('hairDeepShadowAabbScale', 1),
    /** How the layers of a deep shadow are filtered, 0 to 4: 0 and 4 none, 1 2x2, 2 6x6, 3 soft
     *  with a kernel of hairDeepShadowKernelAperture degrees (2 by default). Takes a whole number
     *  from 0 to 4. @defaultValue 2 */
    hairDeepShadowKernelType: integer('hairDeepShadowKernelType', 2, [0, 4]),
    /** Filter of the shadow the strands cast on the surfaces in the classic shadow mode, 0 to 4: 0
     *  a 2x2 filter, 1 a 4x4 one, 2 and 3 Gaussians of 8 and 16 taps, 4 a Gaussian of 8 taps on the
     *  hair count of the layers (4 by default). Takes a whole number from 0 to 4. @defaultValue
     *  4 */
    hairDeepShadowMaskKernelType: integer('hairDeepShadowMaskKernelType', 4, [0, 4]),
    /** How the rays of the shadow the strands cast on the surfaces through the voxels are jittered,
     *  0 to 2: 0 the interleaved gradient noise, 1 the same with a second pair of numbers, 2 the
     *  blue noise (2 by default). Takes a whole number from 0 to 2. @defaultValue 2 */
    hairDeepShadowRandomType: integer('hairDeepShadowRandomType', 2, [0, 2]),
    /** Degrees: the aperture of the soft kernel (hairDeepShadowKernelType 3) (1 by default).
     *  @defaultValue 1 */
    hairDeepShadowKernelAperture: number('hairDeepShadowKernelAperture', 1, ANY_NUMBER),
    /** Scale, from 0, on the hair count a deep shadow gives, to make up for the fibres a groom
     *  lacks (2 by default). Takes a finite number of at least 0. @defaultValue 2 */
    hairDeepShadowDensityScale: nonNegative('hairDeepShadowDensityScale', 2),
    /** Scale, from 0, on the first layer's depth that biases the deep shadow's depth test (0.05 by
     *  default). Takes a finite number of at least 0. @defaultValue 0.05 */
    hairDeepShadowDepthBiasScale: nonNegative('hairDeepShadowDepthBiasScale', 0.05),
    /** Centimetres, from 0.01 to 100: the width of the smallest voxel (0.3 by default). Takes a
     *  number from 0.01 to 100. @defaultValue 0.3 */
    hairVoxelWorldSize: number('hairVoxelWorldSize', 0.3, [0.01, 100]),
    /** Voxels a side of a page of the volume, from 2 to 256, rounded up to a power of two and held
     *  to 8 at least (32 by default). Takes a whole number from 2 to 256. @defaultValue 32 */
    hairVoxelPageResolution: integer('hairVoxelPageResolution', 32, [2, 256]),
    /** Pages a side of the volume's storage, a whole number from 1 (14 by default); the volume
     *  holds this cubed pages. Takes a whole number of at least 1. @defaultValue 14 */
    hairVoxelPageCountPerDim: count('hairVoxelPageCountPerDim', 14, 1),
    /** Pixels, a whole number from 1 to 50: the size on the screen a voxel is fitted to (1 by
     *  default). Takes a whole number from 1 to 50. @defaultValue 1 */
    hairVoxelSizeInPixel: integer('hairVoxelSizeInPixel', 1, [1, 50]),
    /** Whether the pages the volume holds follow what the view needs, from the feedback of the
     *  previous image; true by default. @defaultValue true */
    hairVoxelAdaptive: flag('hairVoxelAdaptive', true),
    /** Speed from 0 to 1 at which the adaptive allocation corrects itself (0.1 by default); faster
     *  adapts sooner but may oscillate between too many and too few pages. Takes a number from 0 to
     *  1. @defaultValue 0.1 */
    hairVoxelAdaptiveCorrectionSpeed: number('hairVoxelAdaptiveCorrectionSpeed', 0.1, [0, 1]),
    /** Share from 0 to 1 of the pages kept as a margin against allocating too many (0.9 by
     *  default). Takes a number from 0 to 1. @defaultValue 0.9 */
    hairVoxelAdaptiveCorrectionThreshold: number(
      'hairVoxelAdaptiveCorrectionThreshold',
      0.9,
      [0, 1],
    ),
    /** Whether the pages are allocated on the GPU, from a page index sized by the box of the
     *  strands; true by default. @defaultValue true */
    hairVoxelGpuDriven: flag('hairVoxelGpuDriven', true),
    /** Entries a side, a whole number from 1, of the least page index kept while the pages are
     *  allocated on the GPU (32 by default). Takes a whole number of at least 1. @defaultValue
     *  32 */
    hairVoxelGpuDrivenMinPageIndexResolution: count(
      'hairVoxelGpuDrivenMinPageIndexResolution',
      32,
      1,
    ),
    /** Entries a side, a whole number from 1, of the greatest page index kept while the pages are
     *  allocated on the GPU (64 by default). Takes a whole number of at least 1. @defaultValue
     *  64 */
    hairVoxelGpuDrivenMaxPageIndexResolution: count(
      'hairVoxelGpuDrivenMaxPageIndexResolution',
      64,
      1,
    ),
    /** Whether an entry of the page index whose page holds no voxel is made invalid; true by
     *  default. @defaultValue true */
    hairVoxelInvalidateEmptyPageIndex: flag('hairVoxelInvalidateEmptyPageIndex', true),
    /** Whether the depth of the opaque surfaces is written into the volume as an occluder; true by
     *  default. @defaultValue true */
    hairVoxelInjectOpaqueDepth: flag('hairVoxelInjectOpaqueDepth', true),
    /** Voxels, a whole number from 0, under the opaque surface at which its depth is written (3 by
     *  default). Takes a whole number of at least 0. @defaultValue 3 */
    hairVoxelInjectOpaqueBiasCount: count('hairVoxelInjectOpaqueBiasCount', 3, 0),
    /** Voxels, a whole number from 0, marked opaque along the view under the opaque surface (6 by
     *  default). Takes a whole number of at least 0. @defaultValue 6 */
    hairVoxelInjectOpaqueMarkCount: count('hairVoxelInjectOpaqueMarkCount', 6, 0),
    /** How the voxelization and the march are jittered: 'randomized' (default) a different offset
     *  each image, 'none' no offset, 'constant' the same offset every image. Takes one of
     *  'randomized', 'none', 'constant'. @defaultValue "randomized" */
    hairVoxelJitter: choice('hairVoxelJitter', 'randomized', VOXEL_JITTERS),
    /** Rays, a whole number from 1 to 16, that a pixel of the strands casts toward a light through
     *  its shadow map (1 by default); never more than the light casts. Takes a whole number from 1
     *  to 16. @defaultValue 1 */
    shadowMarchSamplesPerRayHair: integer('shadowMarchSamplesPerRayHair', 1, [
      1,
      SHADOW_RAY_COUNT_MAX,
    ]),
  })

/** How the debug view of the voxels marches the volume, the default first. */
const VOXEL_DEBUG_TRAVERSALS = ['linear', 'mip'] as const

/** The settings of the G-buffer write and of the debug views. */
const debugRules = () =>
  rulesOf({
    /** Whether, and how much of, the strands are written into the surfaces after they are laid on
     *  the image, for the passes that read the surfaces next, a whole number from 0 to 3 (1 by
     *  default): 0 nothing, 1 a placeholder (the strand's tangent as the normal, the hair shading
     *  model, no colour), 2 the normal (the mean tangent of the pixel's samples) and the roughness,
     *  3 the whole surface (the mean base colour too) and the depth of the nearest strand. Takes a
     *  whole number from 0 to 3. @defaultValue 1 */
    hairWriteGBufferData: integer('hairWriteGBufferData', 1, [0, 3]),
    /** Whether the culling of the grooms by a directional light's shadow is drawn over the image,
     *  in every view: the view frustum in blue, the light's bound in purple, the box of each groom
     *  in the light's space green where it reaches the frustum and yellow where it does not, and in
     *  the world in red; false by default. @defaultValue false */
    hairCastShadowWhenOutOfViewDebug: flag('hairCastShadowWhenOutOfViewDebug', false),
    /** Rank, a whole number from 0, of the deep shadow that the diagnostic view
     *  hair-deep-opacity-maps draws: its depth and its layers, side by side over the image (0 by
     *  default). Takes a whole number of at least 0. @defaultValue 0 */
    hairDeepShadowDebugIndex: count('hairDeepShadowDebugIndex', 0, 0),
    /** Divisor, from 0, of the layers' values in the view hair-deep-opacity-maps (20 by default).
     *  Takes a finite number of at least 0. @defaultValue 20 */
    hairDeepShadowDebugScale: nonNegative('hairDeepShadowDebugScale', 20),
    /** Whether the views hair-light-bounds and hair-deep-opacity-maps draw the box of each macro
     *  group; false by default. @defaultValue false */
    hairDeepShadowDebugMacroBounds: flag('hairDeepShadowDebugMacroBounds', false),
    /** Whether the views hair-light-bounds and hair-deep-opacity-maps draw the frustum of each deep
     *  shadow; false by default. @defaultValue false */
    hairDeepShadowDebugShadowBounds: flag('hairDeepShadowDebugShadowBounds', false),
    /** How the view hair-voxels-density marches the volume: 'linear' (default) a voxel a step,
     *  'mip' through the levels of the pages. Takes one of 'linear', 'mip'. @defaultValue
     *  "linear" */
    hairVoxelDebugTraversal: choice('hairVoxelDebugTraversal', 'linear', VOXEL_DEBUG_TRAVERSALS),
    /** Whether the view hair-voxels-density draws the strands' count along each pixel's ray, from
     *  green to red; true by default. @defaultValue true */
    hairVoxelDebugDrawVoxels: flag('hairVoxelDebugDrawVoxels', true),
    /** Whether the view hair-voxels-density draws the first page that holds voxels along each
     *  pixel's ray instead of the count; false by default. @defaultValue false */
    hairVoxelDebugDrawPages: flag('hairVoxelDebugDrawPages', false),
    /** Level of the pages, a whole number from -1 to 8, that the view hair-voxels-density marches;
     *  below 0 (-1 by default) the march picks the level by its step. Takes a whole number from -1
     *  to 8. @defaultValue -1 */
    hairVoxelDebugForcedMip: integer('hairVoxelDebugForcedMip', -1, [-1, 8]),
  })

/** The hair strands' run-time settings by field, each with its default. */
export const HAIR_STRANDS_RULES = /* @__PURE__ */ (() =>
  rulesOf({ ...visibilityRules(), ...volumeRules(), ...lightRules(), ...debugRules() }))()
/** The hair strands setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readHairStrandsSetting = /* @__PURE__ */ contextReader(HAIR_STRANDS_RULES)
/** The field of one setting of the hair strands. */
export type HairStrandsField = keyof typeof HAIR_STRANDS_RULES
/** The hair strands' settings as a host writes them, by their fields: each its value, or nothing
 *  for its default. */
export type HairStrandsOptions = SettingOptions<typeof HAIR_STRANDS_RULES>
