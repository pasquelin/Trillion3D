import {
  choiceSetting as choice,
  contextReader,
  countSetting as count,
  flagSetting as flag,
  INT32_RANGE,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
} from './settingRules.ts'

/** The views of the path tracer's payload `pathTracingDebugView` draws in place of the lit image, in the order the shader numbers them (the first, `none`, draws the lit image). */
export const PATH_TRACING_DEBUG_VIEW_MODES = [
  'none',
  'Radiance',
  'WorldNormal',
  'WorldSmoothNormal',
  'WorldGeoNormal',
  'BaseColor',
  'DiffuseColor',
  'SpecularColor',
  'TransparencyColor',
  'Metallic',
  'Specular',
  'Roughness',
  'Anisotropy',
  'IOR',
  'ShadingModel',
  'LightGroupMask',
  'WorldPosition',
  'PrimaryRays',
  'WorldTangent',
  'LightGridCount',
  'LightGridAxis',
  'LightGridListHash',
  'LightGridSingular',
  'VolumeLightCount',
  'HitKind',
  'TransparencyCount',
  'SSSColor',
  'SSSRadius',
  'SSSWeight',
  'SSSPhase',
  'FuzzColor',
  'FuzzRoughness',
  'FuzzAmount',
  'BSDFOpacity',
  'BackfacingNormal',
  'TriangleID',
  'InstanceID',
  'ClusterID',
] as const

/**
 * THE VIEW'S SETTINGS OF THE PATH TRACER AND ITS DENOISER: a render mode of its own that traces the scene's
 * triangles, bounce after bounce, and adds the samples of each image to those of the one before while the view stands
 * still, until the sample count is reached. Run-time settings, as `./settingRules.ts` says; the quality levels write none
 * of them.
 *
 * - `pathTracing` (off): whether the view is drawn by the path tracer; off, none of the others is read;
 * - `pathTracingUnstableFeatures` (off): whether the rarely used modes are on, which adaptive sampling is;
 * - `pathTracingPixelSamples` (2048) and `pathTracingBounceLimit` (32): the samples each pixel gathers, and the bounces of a path;
 * - `pathTracingPackDepth` (6): the last bounce whose paths are compacted into a list of their own (a value
 *   under one, or past the last bounce, compacts every bounce); the bounces after it go on over the paths that list holds, the ones that ended left alone, without being packed again;
 * - `pathTracingGpuDrivenDispatch` (off): whether each compacted bounce is dispatched over exactly the paths still alive (the count the bounce before wrote, read by the GPU), where off it is
 *   dispatched over every path of the tile and the surplus threads end at once; the image is the same;
 * - `pathTracingTileSize` (2048): the side of the tiles the image is traced in;
 * - `pathTracingNoiseDrivenSampling` (off), `pathTracingNoiseDrivenSamplingTolerance` (0.001) and
 *   `pathTracingNoiseDrivenSamplingView` (0, to 7): whether a pixel whose error is under the threshold is no more traced (it
 *   needs `pathTracingUnstableFeatures`), and the view that shows which pixels are, their sample counts or a level of the
 *   error's mip chain;
 * - `pathTracingProgressBar` (on): the bar that shows the samples gathered, until the count is reached;
 * - `pathTracingSweepMode` (off): the path tracer draws only the right of the cursor, the frame under it left to show;
 * - `pathTracingDenoiseKind` (on), `pathTracingDenoiseNormalFrame` (0) and `pathTracingNeighbourDenoise` (on): the denoiser
 *   of the last sample, the space the normals it reads are in (0 the world's, 1 the camera's) and its spatial stage;
 * - `pathTracingHistoryDenoise` (off) and `pathTracingHistoryDenoiseMode` (1): its temporal stage, and when the
 *   denoiser runs (0 and 1 at the last sample, 2 at every image);
 * - `pathTracingSampleWeighting` (2), `pathTracingWeightingCorrection` (on) and `pathTracingPathClamp` (24): how the lights are integrated
 *   (0 the material's samples alone, 1 the lights' alone, 2 both, weighed against each other), whether the sky's importance sampling is
 *   compensated for what the material's samples already find (only in mode 2), and the brightest a path off the camera's ray adds;
 * - `pathTracingSoftCaustics` (on), `pathTracingEmissiveLight` (on) and `pathTracingBackdropOpacity` (0): whether the paths
 *   that would turn a smooth surface's light into a caustic are roughened, whether emissive surfaces light the scene, and the alpha of
 *   a pixel that meets nothing;
 * - `pathTracingSequenceKind` (0), `pathTracingFixedSeed` (on) and `pathTracingSkyLightReuse` (on): the random
 *   numbers (0 a sequence of its own for each pixel, 1 one shared across the pixels so that the error spreads out at the last sample),
 *   whether the sequence goes on from one restart to the next, and whether the sky's importance tables are kept between images;
 * - `pathTracingPixelFilterWidth` (3): the width of the anti-aliasing filter the camera's rays are drawn through, a Gaussian whose width covers plus or minus three standard
 *   deviations (3 is a standard deviation of half a pixel);
 * - `pathTracingShownLights` (0): which lights the camera's rays see (0 none, 1 all, 2 the sky alone);
 * - `pathTracingLightCellCount` (256), `pathTracingLightCellMaxLights` (128) and `pathTracingLightCellAxis` (-1): the grid that
 *   culls the lights a point need not look at, its side, the most lights a cell keeps, and the axis it is projected along (-1 the best).
 *
 * The visualization (`pathTracingDebugView`, `none`): one of `PATH_TRACING_DEBUG_VIEW_MODES`, a field of the first hit drawn in place of the lit image, one sample, no denoiser; `pathTracingDebugViewCap` (16) the lights (or the cells' lights) the
 * views that turn a count into a colour take as the red end of their ramp (a cell past it is pink); `pathTracingDebugViewOcclusionRange` (2, metres) how far the occlusion ray of the views that need a little shading goes, a negative value
 * shading by the facing ratio instead; `pathTracingDebugViewTranslucent` (on) whether the views see the meshes that are translucent whole (off, the rays go through them and only the opaque surfaces show), and
 * `pathTracingDebugViewSamples` (1) the samples the `PrimaryRays` view gathers (the other views take one). The views see every layer a ray goes through, the colours of the layers added in proportion to
 * what they cover, and `PrimaryRays` is the path tracer itself with no air or cloud, no denoiser and no adaptive sampling.
 *
 * The traced atmosphere: `pathTracingExactSky` (-1) whether the air is a volume the paths scatter in (1), is left to the sky light (0), or follows the view's post process setting (-1, which is off
 * where the post process sets none); `pathTracingSkyDepthTableSize` (512) and `pathTracingSkyDepthTableSamples` (16384) the side of the table of the air's optical depth and the
 * samples integrated for each of its texels; `pathTracingSkyGround` (off) whether the camera's rays see the planet's ground (the paths that scattered in the air always do);
 * `pathTracingClosedFormTransmittance` (on) whether the transmittance through the air is read from that table (off, it is estimated by null tracking) and `pathTracingMarchStepLimit` (768) the most steps a ray takes in a volume;
 * `pathTracingVolumeSampleWeighting` (1) how the local lights light a volume (the air and the clouds): 0 by the scattering events the density gives, 1 by a point chosen on the ray's stretch of the volume in proportion to the light's reach (equi-angular sampling), the events then
 * lighting by the lights at infinity alone.
 *
 * The traced clouds (they need the traced air and a sky with a clouds part): `pathTracingExactClouds` (on) whether the paths march the cloud layer's material as a volume; `pathTracingCloudSkipMapSize` (512)
 * and `pathTracingCloudSkipMapSamples` (64) the side of the map of the densest cloud and the cloud's heights each column of the layer holds, which bounds the march, and the samples of the material each image adds to
 * each of its texels; `pathTracingCloudSkipMapView` (off) draws the map in place of the clouds; `pathTracingCloudBounceMode` (1) how the light scattered more than once in a cloud is made (0 none: the material's
 * approximation is ignored and the roughness cutoff applies, 1 the material's approximation, the cutoff applying, 2 by the paths alone, the cutoff lifted); `pathTracingCloudRoughnessLimit` (0.05) the roughness of the path beyond which
 * the clouds are not marched.
 *
 * Current limits: a hit's material is read back from the lit image where the surface shows, else from the surface atlas's imprints (no per-hit
 * material evaluation yet); no glass, subsurface, cloth or hair lobes; no capsule lights, light profiles, light patterns or rectangle light textures;
 * the clouds are traced only where the device binds the sampled textures their material and map take beside the finish's own.
 *
 * The denoiser: a prepass keeps each pixel's running mean and variance (`pathTracingDenoiseKindVarianceType` 0 a variance per colour channel, 1 one
 * for the luminance, the albedo and the normals' length; `pathTracingDenoiseKindRankedLuminanceVariance` ranks the channels first;
 * `pathTracingDenoiseKindOutputVarianceTexture` always writes the variance image); the spatial stage filters the radiance guided by the albedo,
 * the normals and that variance; the temporal stage estimates the motion between the last denoised image and this one on a pyramid of 7 levels
 * (`...TemporalDenoiserDistanceMetrics` 0 luminance, 1 colour, 2 CIE 2000 difference; `...SubPixelOffset`, `...SubPixelOffsetStartMip`,
 * `...MotionOperation`, `...TotalVariation`, `...PatchCount`), then blends the warped history in (`...Kappa`, `...Eta`, `...DeltaE`,
 * `...DeltaEHighFrequency`, `...Alpha`; Kappa and Eta at -1 are derived from DeltaE); `...Source` picks what the motion is estimated on
 * (0 the denoised radiance, 1 normals, 2 albedo, 3 raw radiance, else a fusion of the variances); `...VisualizeMotionVector` and
 * `...VisualizeWarp` (1 the warped history, 2 the weights and the warp) draw the motion on the image.
 */
export const PATH_TRACING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the view is drawn by the path tracer (false, the default): a render mode that traces
     *  the scene's triangles, bounce after bounce, and keeps adding the samples of each image to
     *  those of the one before while the view and the scene stand still, until
     *  pathTracingPixelSamples is reached. @defaultValue false */
    pathTracing: flag('pathTracing', false),
    /** Whether the path tracer’s rarely used modes are on (false, the default); adaptive sampling
     *  is one, and pathTracingNoiseDrivenSampling has no effect without it. @defaultValue false */
    pathTracingUnstableFeatures: flag('pathTracingUnstableFeatures', false),
    /** How many samples each pixel gathers before the image stops accumulating: 2048 by default, 1
     *  at least. Takes a whole number of at least 1. @defaultValue 2048 */
    pathTracingPixelSamples: count('pathTracingPixelSamples', 2048, 1),
    /** How many bounces a path may take: 32 by default, 0 for the light that reaches the eye
     *  straight from the first surface. Takes a whole number of at least 0. @defaultValue 32 */
    pathTracingBounceLimit: count('pathTracingBounceLimit', 32, 0),
    /** The last bounce whose live paths are packed together before it is traced (6 by default); a
     *  value under 1, or past pathTracingBounceLimit, packs every bounce. Takes a whole number from
     *  -2147483648 to 2147483647. @defaultValue 6 */
    pathTracingPackDepth: integer('pathTracingPackDepth', 6, INT32_RANGE),
    /** Whether each packed bounce is dispatched over exactly the paths still alive (true: the GPU
     *  reads the count the bounce before wrote), or over every path of the tile with the surplus
     *  threads ending at once (false, the default). @defaultValue false */
    pathTracingGpuDrivenDispatch: flag('pathTracingGpuDrivenDispatch', false),
    /** The side, in pixels, of the tiles the image is traced in: 2048 by default. Takes a whole
     *  number of at least 1. @defaultValue 2048 */
    pathTracingTileSize: count('pathTracingTileSize', 2048, 1),
    /** Whether a pixel whose error has fallen under pathTracingNoiseDrivenSamplingTolerance stops
     *  being traced (false, the default). @defaultValue false */
    pathTracingNoiseDrivenSampling: flag('pathTracingNoiseDrivenSampling', false),
    /** The perceptual error under which a pixel is no more sampled when adaptive sampling is on:
     *  0.001 by default, from 0. Takes a finite number of at least 0. @defaultValue 0.001 */
    pathTracingNoiseDrivenSamplingTolerance: nonNegative(
      'pathTracingNoiseDrivenSamplingTolerance',
      0.001,
    ),
    /** A view that shows how adaptive sampling works, from 0 to 7 (0, the default, none): 1 the
     *  active pixels as a heat map (the converged ones are shown as they are), 2 the sample count
     *  of each pixel against the current maximum, 3 to 7 a level of the error’s mip chain. Takes a
     *  whole number from 0 to 7. @defaultValue 0 */
    pathTracingNoiseDrivenSamplingView: integer('pathTracingNoiseDrivenSamplingView', 0, [0, 7]),
    /** Whether a bar shows the samples gathered against pathTracingPixelSamples (true, the
     *  default); it goes away when the count is reached and the accumulation stops. @defaultValue
     *  true */
    pathTracingProgressBar: flag('pathTracingProgressBar', true),
    /** Whether the path tracer is drawn only to the right of the cursor (false, the default), the
     *  normal frame left to show to the cursor’s left, to compare the two; the whole image is
     *  traced all the same, so that the accumulation stays in step. @defaultValue false */
    pathTracingSweepMode: flag('pathTracingSweepMode', false),
    /** Whether the image is denoised (true, the default): the denoiser reads the radiance with its
     *  albedo, normals and depth once the last sample is gathered, or, when the accumulation has
     *  stopped, as soon as this is turned on. @defaultValue true */
    pathTracingDenoiseKind: flag('pathTracingDenoiseKind', true),
    /** The space the normals the denoiser reads are in: 0, the default, the world’s; 1 the
     *  camera’s, for which a pass converts them before the denoiser reads them. Takes a whole
     *  number from 0 to 1. @defaultValue 0 */
    pathTracingDenoiseNormalFrame: integer('pathTracingDenoiseNormalFrame', 0, [0, 1]),
    /** Whether the denoiser’s spatial stage runs (true, the default): the radiance filtered,
     *  edge-aware, guided by the albedo, the normals and the per-pixel variance of the prepass.
     *  @defaultValue true */
    pathTracingNeighbourDenoise: flag('pathTracingNeighbourDenoise', true),
    /** Whether the denoiser’s temporal stage runs (false, the default): it estimates the motion
     *  between the last denoised image and this one, finds where the history can be trusted, and
     *  blends it in. @defaultValue false */
    pathTracingHistoryDenoise: flag('pathTracingHistoryDenoise', false),
    /** When the denoiser runs: 0 or 1 (the default) once, at the last sample, as in offline
     *  rendering; 2 at every image, to see it work while the image accumulates. Takes a whole
     *  number from 0 to 2. @defaultValue 1 */
    pathTracingHistoryDenoiseMode: integer('pathTracingHistoryDenoiseMode', 1, [0, 2]),
    /** Which variance the denoiser’s prepass keeps per pixel: 0 one per colour channel of the
     *  radiance, 1 (the default) one for the luminance, one for the albedo and the length of the
     *  mean normal (a short mean normal means normals that disagree), and the alpha. Takes a whole
     *  number from 0 to 1. @defaultValue 1 */
    pathTracingDenoiseKindVarianceType: integer('pathTracingDenoiseKindVarianceType', 1, [0, 1]),
    /** Whether the variance image (the standard error of the mean) is always written (false, the
     *  default: only when the spatial stage or a feature fusion needs it). @defaultValue false */
    pathTracingDenoiseKindOutputVarianceTexture: flag(
      'pathTracingDenoiseKindOutputVarianceTexture',
      false,
    ),
    /** Whether the luminance used for the variance ranks the channels first (false, the default):
     *  better in dim, high-variance light such as dawn or dusk. @defaultValue false */
    pathTracingDenoiseKindRankedLuminanceVariance: flag(
      'pathTracingDenoiseKindRankedLuminanceVariance',
      false,
    ),
    /** Whether the motion the temporal stage found is drawn over the image (false, the default): a
     *  colour wheel by direction and length, with arrows on a grid. @defaultValue false */
    pathTracingHistoryDenoiseMotionView: flag('pathTracingHistoryDenoiseMotionView', false),
    /** Whether the motion is refined under a pixel by a quadratic fit (true, the default).
     *  @defaultValue true */
    pathTracingHistoryDenoiseSubPixelOffset: flag('pathTracingHistoryDenoiseSubPixelOffset', true),
    /** How fast the history weight falls with the matching error (-1, the default, derives it from
     *  pathTracingHistoryDenoiseColourGap). Takes a number from -1 to 1000000. @defaultValue -1 */
    pathTracingHistoryDenoiseSharpness: number('pathTracingHistoryDenoiseSharpness', -1, [-1, 1e6]),
    /** The matching error under which the history keeps its full weight (1 by default; -1 takes the
     *  error of one just-noticeable colour difference). Takes a number from -1 to 1000000.
     *  @defaultValue 1 */
    pathTracingHistoryDenoiseStep: number('pathTracingHistoryDenoiseStep', 1, [-1, 1e6]),
    /** The CIE colour difference at which the low-frequency history weight reaches zero (5 by
     *  default; 1 is barely visible, 10 visible at a glance). Takes a number from 0 to 1000000.
     *  @defaultValue 5 */
    pathTracingHistoryDenoiseColourGap: number('pathTracingHistoryDenoiseColourGap', 5, [0, 1e6]),
    /** The per-pixel CIE colour difference between the warped history and the new image from which
     *  the history weight is cut (2.1 by default, used from 1 up; a value below is raised to 1).
     *  Takes a number from 0 to 1000000. @defaultValue 2.1 */
    pathTracingHistoryDenoiseColourGapDetail: number(
      'pathTracingHistoryDenoiseColourGapDetail',
      2.1,
      [0, 1e6],
    ),
    /** The weight of the history in the exponential average (1 by default). Takes a number from 0
     *  to 1000000. @defaultValue 1 */
    pathTracingHistoryDenoiseBlend: number('pathTracingHistoryDenoiseBlend', 1, [0, 1e6]),
    /** What the motion is estimated on: 0 (the default) the last denoised radiance against the new
     *  image, 1 the normals, 2 the albedo, 3 the raw radiance, any other value a fusion of the
     *  variances. Takes a whole number from -2147483648 to 2147483647. @defaultValue 0 */
    pathTracingHistoryDenoiseInput: integer('pathTracingHistoryDenoiseInput', 0, INT32_RANGE),
    /** The coarsest level of the 7-level pyramid from which the sub-pixel motion is estimated (8 by
     *  default: every level). Takes a whole number from 0 to 64. @defaultValue 8 */
    pathTracingHistoryDenoiseSubPixelFirstLevel: integer(
      'pathTracingHistoryDenoiseSubPixelFirstLevel',
      8,
      [0, 64],
    ),
    /** 0 uses the motion estimated as it is; 1 (the default) subtracts the motion estimated of the
     *  image against itself, which removes the bias of the sub-pixel fit. Takes a whole number from
     *  0 to 1. @defaultValue 1 */
    pathTracingHistoryDenoiseMotionStep: integer('pathTracingHistoryDenoiseMotionStep', 1, [0, 1]),
    /** 0 (the default) none; 1 draws the history warped by the motion; 2 the same with the weights.
     *  Takes a whole number from 0 to 2. @defaultValue 0 */
    pathTracingHistoryDenoiseVisualizeWarp: integer(
      'pathTracingHistoryDenoiseVisualizeWarp',
      0,
      [0, 2],
    ),
    /** How two pixels are compared to find the motion: 0 their luminance, 1 their colour distance,
     *  2 (the default) the CIE 2000 colour difference. Takes a whole number from 0 to 2.
     *  @defaultValue 2 */
    pathTracingHistoryDenoiseMetrics: integer('pathTracingHistoryDenoiseMetrics', 2, [0, 2]),
    /** Whether less history is used where the matching error varies a lot in a neighbourhood (true,
     *  the default). @defaultValue true */
    pathTracingHistoryDenoiseVariationWeight: flag(
      'pathTracingHistoryDenoiseVariationWeight',
      true,
    ),
    /** How many similar patches are merged by a bilateral weight in the temporal blend (1 by
     *  default, up to 16). Takes a whole number from 1 to 16. @defaultValue 1 */
    pathTracingHistoryDenoiseWindowCount: integer(
      'pathTracingHistoryDenoiseWindowCount',
      1,
      [1, 16],
    ),
    /** Draws a field of what each pixel sees in place of the lit image (default none, the lit
     *  image): a normal or the tangent, a colour, the transparency (its colour, or the count of
     *  translucent surfaces the ray goes through), the roughness, the anisotropy, the index of
     *  refraction, the shading model, the light groups, the position, the light grid’s count, axis,
     *  list or singular cells, the lights a volume sees, which side of the surface is hit, the
     *  fuzz, the subsurface colour, radius, weight or phase, the opacity, or a colour by the
     *  triangle, the instance or the cluster; PrimaryRays is the path tracer itself with no air,
     *  cloud, denoiser or adaptive sampling. Takes one of 'none', 'Radiance', 'WorldNormal',
     *  'WorldSmoothNormal', 'WorldGeoNormal', 'BaseColor', 'DiffuseColor', 'SpecularColor',
     *  'TransparencyColor', 'Metallic', 'Specular', 'Roughness', 'Anisotropy', 'IOR',
     *  'ShadingModel', 'LightGroupMask', 'WorldPosition', 'PrimaryRays', 'WorldTangent',
     *  'LightGridCount', 'LightGridAxis', 'LightGridListHash', 'LightGridSingular',
     *  'VolumeLightCount', 'HitKind', 'TransparencyCount', 'SSSColor', 'SSSRadius', 'SSSWeight',
     *  'SSSPhase', 'FuzzColor', 'FuzzRoughness', 'FuzzAmount', 'BSDFOpacity', 'BackfacingNormal',
     *  'TriangleID', 'InstanceID', 'ClusterID'. @defaultValue "none" */
    pathTracingDebugView: choice('pathTracingDebugView', 'none', PATH_TRACING_DEBUG_VIEW_MODES),
    /** Whether the views see the meshes that are translucent whole (true, the default); off, the
     *  rays go through them and only the opaque surfaces show. @defaultValue true */
    pathTracingDebugViewTranslucent: flag('pathTracingDebugViewTranslucent', true),
    /** The samples per pixel the PrimaryRays view gathers (1 by default); the other views take one.
     *  Takes a whole number of at least 1. @defaultValue 1 */
    pathTracingDebugViewSamples: count('pathTracingDebugViewSamples', 1, 1),
    /** The lights the views that turn a count into a colour take as the red end of their blue to
     *  red ramp (16 by default); a cell past it is pink. Takes a whole number of at least 1.
     *  @defaultValue 16 */
    pathTracingDebugViewCap: count('pathTracingDebugViewCap', 16, 1),
    /** How far, in metres, the occlusion ray goes that gives the views of the payload a little
     *  shading (2 by default); a negative value shades by the facing ratio instead. Takes a number
     *  from -1000000 to 1000000. @defaultValue 2 */
    pathTracingDebugViewOcclusionRange: number(
      'pathTracingDebugViewOcclusionRange',
      2,
      [-1e6, 1e6],
    ),
    /** How the lights are integrated at each surface the path meets: 0 by the material’s samples
     *  alone, 1 by sampling the lights alone, 2 (the default) by both, each weighed against the
     *  other so that neither is counted twice. Takes a whole number from 0 to 2. @defaultValue 2 */
    pathTracingSampleWeighting: integer('pathTracingSampleWeighting', 2, [0, 2]),
    /** Whether the sky’s importance sampling leaves out what the material’s samples already find
     *  well (true, the default): the average of the sky is taken from its table, so that dim parts
     *  are left to the material and the lights’ samples go to the bright ones. @defaultValue
     *  true */
    pathTracingWeightingCorrection: flag('pathTracingWeightingCorrection', true),
    /** The brightest a path that has left the camera’s ray adds to a pixel, from 1 to 65504 (24 by
     *  default); a brighter path is dimmed to it, its colour kept. Takes a number from 1 to 65504.
     *  @defaultValue 24 */
    pathTracingPathClamp: number('pathTracingPathClamp', 24, [1, 65504]),
    /** Whether the paths that would carry a smooth surface’s light onto a rough one, the caustics,
     *  are roughened so that they stop making speckles (true, the default). @defaultValue true */
    pathTracingSoftCaustics: flag('pathTracingSoftCaustics', true),
    /** Whether emissive surfaces light the scene (true, the default). @defaultValue true */
    pathTracingEmissiveLight: flag('pathTracingEmissiveLight', true),
    /** The alpha of a pixel whose ray meets nothing, from 0, transparent (the default), to 1,
     *  solid. Takes a number from 0 to 1. @defaultValue 0 */
    pathTracingBackdropOpacity: number('pathTracingBackdropOpacity', 0, [0, 1]),
    /** The random numbers of the paths: 0 (the default) a sequence of its own for each pixel; 1 one
     *  sequence across the whole image, ordered along a curve so that the error of the last sample
     *  spreads out like blue noise (the error of the samples before it looks like white noise).
     *  Takes a whole number from 0 to 1. @defaultValue 0 */
    pathTracingSequenceKind: integer('pathTracingSequenceKind', 0, [0, 1]),
    /** Whether the sequence of random numbers goes on from one restart of the accumulation to the
     *  next (true, the default), so that no pattern repeats; off, each restart begins the same
     *  sequence over, for images that must be the same twice. @defaultValue true */
    pathTracingFixedSeed: flag('pathTracingFixedSeed', true),
    /** Whether the sky’s sampling tables are kept from one image to the next (true, the default);
     *  off, they are made again at each image, for measuring. @defaultValue true */
    pathTracingSkyLightReuse: flag('pathTracingSkyLightReuse', true),
    /** The width of the anti-aliasing filter the camera’s rays are drawn through, in pixels (3 by
     *  default, from 0 to 64): each sample of a pixel is jittered by a Gaussian whose width covers
     *  plus or minus three standard deviations, so 3 is a standard deviation of half a pixel. Takes
     *  a number from 0 to 64. @defaultValue 3 */
    pathTracingPixelFilterWidth: number('pathTracingPixelFilterWidth', 3, [0, 64]),
    /** Which lights the camera’s own rays see: 0 (the default) none, 1 all of them, 2 the sky
     *  alone. Takes a whole number from 0 to 2. @defaultValue 0 */
    pathTracingShownLights: integer('pathTracingShownLights', 0, [0, 2]),
    /** The side of the grid that culls the lights a point need not look at: 256 by default, a power
     *  of two (a number between is rounded up). Takes a whole number of at least 1. @defaultValue
     *  256 */
    pathTracingLightCellCount: count('pathTracingLightCellCount', 256, 1),
    /** The most lights a cell of that grid keeps, from 1 to 256 (128 by default); the lights of the
     *  scene, if fewer, are all it can keep. Takes a whole number from 1 to 256. @defaultValue
     *  128 */
    pathTracingLightCellMaxLights: integer('pathTracingLightCellMaxLights', 128, [1, 256]),
    /** The axis the lights are projected along to make the grid: 0, 1 or 2, or -1 (the default) for
     *  the best of the three at each cell. Takes a whole number from -1 to 2. @defaultValue -1 */
    pathTracingLightCellAxis: integer('pathTracingLightCellAxis', -1, [-1, 2]),
    /** Whether the paths trace the atmosphere as a volume that scatters light (1), or leave the air
     *  to the sky light (0); -1 (the default) follows the view’s post process setting, which is off
     *  where it sets none. Takes a whole number from -1 to 1. @defaultValue -1 */
    pathTracingExactSky: integer('pathTracingExactSky', -1, [-1, 1]),
    /** The side, in texels, of the table of the air’s optical depth the traced atmosphere reads its
     *  transmittance from: 512 by default, held to what the device makes a texture of. Takes a
     *  whole number of at least 1. @defaultValue 512 */
    pathTracingSkyDepthTableSize: count('pathTracingSkyDepthTableSize', 512, 1),
    /** The samples integrated along the ray of each texel of that table: 16384 by default. Takes a
     *  whole number of at least 1. @defaultValue 16384 */
    pathTracingSkyDepthTableSamples: count('pathTracingSkyDepthTableSamples', 16384, 1),
    /** Whether the camera’s rays see the planet’s ground under the traced atmosphere (default off);
     *  the paths that scattered in the air always see it, so that it colours the air. @defaultValue
     *  false */
    pathTracingSkyGround: flag('pathTracingSkyGround', false),
    /** Whether the transmittance through the traced atmosphere is read from the optical depth table
     *  (true, the default); off, it is estimated by stepping through the volume. @defaultValue
     *  true */
    pathTracingClosedFormTransmittance: flag('pathTracingClosedFormTransmittance', true),
    /** The most steps a ray takes through a volume before it stops (768 by default); raise it if
     *  the limit is reached, which biases the image. Takes a whole number of at least 1.
     *  @defaultValue 768 */
    pathTracingMarchStepLimit: count('pathTracingMarchStepLimit', 768, 1),
    /** How the lamps and rectangles light a volume, the traced air and the clouds: 0 by the
     *  scattering events the density gives, 1 (the default) by a point drawn on the ray’s stretch
     *  of the volume with a density that follows the light’s reach (equi-angular sampling), the
     *  events then lighting by the suns and the sky alone. Takes a whole number from 0 to 1.
     *  @defaultValue 1 */
    pathTracingVolumeSampleWeighting: integer('pathTracingVolumeSampleWeighting', 1, [0, 1]),
    /** Whether the paths march the cloud layer’s material as a volume (true, the default); it needs
     *  the traced atmosphere and a sky with a clouds part; off, the clouds are left to the sky
     *  light. @defaultValue true */
    pathTracingExactClouds: flag('pathTracingExactClouds', true),
    /** The side, in texels, of the map that bounds the clouds’ march: for each column of the layer,
     *  its densest cloud and the lowest and highest heights that hold any (512 by default, from 1
     *  to 4096 and no more than the device makes a texture of). Takes a whole number from 1 to
     *  4096. @defaultValue 512 */
    pathTracingCloudSkipMapSize: integer('pathTracingCloudSkipMapSize', 512, [1, 4096]),
    /** The samples of the cloud material each image adds to each texel of that map (64 by default,
     *  from 1 to 65536); the bounds tighten as the images accumulate. Takes a whole number from 1
     *  to 65536. @defaultValue 64 */
    pathTracingCloudSkipMapSamples: integer('pathTracingCloudSkipMapSamples', 64, [1, 65536]),
    /** Draws the acceleration map in place of the clouds (default off), to judge its resolution.
     *  @defaultValue false */
    pathTracingCloudSkipMapView: flag('pathTracingCloudSkipMapView', false),
    /** How the light scattered several times inside a cloud is made: 0 none, the material’s
     *  approximation ignored and the roughness cutoff applied; 1 (the default) the material’s
     *  approximation, the cutoff applied; 2 by the paths alone, the material’s approximation
     *  ignored and the cutoff lifted. Takes a whole number from 0 to 2. @defaultValue 1 */
    pathTracingCloudBounceMode: integer('pathTracingCloudBounceMode', 1, [0, 2]),
    /** The roughness of a path beyond which the clouds are not marched, to save time: 0.05 by
     *  default, from 0 to 1. Takes a number from 0 to 1. @defaultValue 0.05 */
    pathTracingCloudRoughnessLimit: number('pathTracingCloudRoughnessLimit', 0.05, [0, 1]),
  }))()

export type PathTracingField = keyof typeof PATH_TRACING_RULES

/** The path tracer setting `field` of a runtime's context (`contextReader`): its default where the context holds none. */
export const readPathTracingSetting = /* @__PURE__ */ contextReader(PATH_TRACING_RULES)
/** The path tracer settings as a host writes them, by their fields. */
export type PathTracingOptions = SettingOptions<typeof PATH_TRACING_RULES>
