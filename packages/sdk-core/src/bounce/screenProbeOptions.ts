import { BOUNCE_MAX_LEVELS } from './contracts.ts'
import { nextPow2 } from '../../../math/src/scalar/integers.ts'
import { clamp } from '../../../math/src/scalar/reals.ts'
import type { LightingDataFormat } from '../contracts/lightingDataFormatOptions.ts'
import {
  ANY_NUMBER,
  INT32_RANGE,
  choiceSetting as choice,
  countSetting as count,
  integerSetting as integer,
  flagSetting as flag,
  gatedFlagSetting as gatedFlag,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  positiveSetting as positive,
  contextReader,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from '../contracts/settingRules.ts'

import {
  castsProbes,
  DEFAULT_SCREEN_PROBE_LEVEL,
  SCREEN_PROBE_CONSTANTS,
  SCREEN_PROBE_LEVEL_KNOBS,
  SCREEN_PROBE_LEVELS,
  type LevelKnobs,
  type ScreenProbeLevel,
} from './screenProbeLevels.ts'

/**
 * THE SCREEN PROBES: every image places a probe on each tile of its pixels, traces the screen and the
 * field of world probes from it, filters what it finds, and each pixel reads its indirect light from the
 * probes round it (`lighting/bounce/screen/`). The world probes (`./contracts.ts`) are the far field those
 * rays reach; the pixel no longer reads them. Run-time settings, as `../contracts/settingRules.ts` says:
 * read again at each image, never written in a manifest.
 *
 * LEVELS. `screenProbes` names one quality level of the indirect light (`SCREEN_PROBE_LEVELS`): `'off'`
 * lights nothing the probes do, `'high'`,
 * `'ultra'` (the default) and `'cinematic'` cast probes and each hold the values of their row of
 * `SCREEN_PROBE_LEVEL_KNOBS`; `true` is the default level and `false` `'off'`, as the temporal anti-aliasing's
 * level reads them (`resolveSetting`). The other settings are individual switches, each with its own default,
 * the reference's, in the units of the engine (metres).
 */

/** The furthest a ray looks for a surface by default, in metres (`screenProbeMaxTraceDistance`): the one distance the probes and
 *  the lighting of the surface cache trace to, clamped to the range the rule allows, whatever the scene's size. */
export const MAX_TRACE_DISTANCE_METRES = 200

/** The trace tiles of the radiance cache: `half`, `full` or `supersampled` the resolution every probe's map is traced at, or `automatic`, the
 *  default: each tile of a probe's map is traced at the resolution the directions the screen probes want light from ask for (their cosine
 *  lobes' harmonics, summed into the probe), the whole side where no screen probe has made them. Whichever, a probe is traced at half the
 *  side past the downsample distance and, within the supersample distance, may be traced at twice it. */
const RADIANCE_TRACE_TILES = ['automatic', 'half', 'full', 'supersampled'] as const

/** The values of `radianceCacheIrradianceProbeOffsetMode`: the probes stay on their cell's centre, are moved off the surfaces the image shows, or off the surfaces of the global distance field. */
const PROBE_OFFSET_MODES = ['none', 'gbuffer', 'globalDistanceField'] as const

/** The most the gather's resolution is a multiple of the tracing's (`screenProbeGatherScale`), and the widest the gather is made: the conversion holds the harmonics' basis of the
 *  `gather × gather` texels of a probe in the workgroup's memory (nine floats a texel, with the light and the occlusion), 16 × 16 texels in about 15.4 kilobytes (9216 bytes of basis, 4096 of light, 2048 of occlusion), within the 16
 *  kilobytes every device grants, so the conversion's sums by subgroups, which hold more, are for a gather no finer than the tracing. */
const MAX_GATHER_SCALE = 4
const MAX_GATHER_SIDE = 16

/** The values of `screenProbeIrradianceFormat`: the level's row, or the format asked. */
const IRRADIANCE_FORMAT_CHOICES = ['level', 'sh3', 'octahedral'] as const

/** The smallest tile the probes are cut at, and the largest. */
const DOWNSAMPLE_RANGE = [4, 64] as const
/** The least and the most the occluders in front of a horizon weigh by (`screenProbeOcclusionForegroundPower`). */
const FOREGROUND_POWER_RANGE = [0.1, 10] as const

/** The ways the indirect light of the opaque surfaces is gathered (`finalGatherMethod`): by screen probes, the default, by an irradiance field — the world's probes placed round the pixels, their irradiance
 *  and occlusion precomputed, interpolated to the pixels —, or by reservoirs: one ray a tile of pixels, its hit kept in a reservoir that is resampled in time and in space, then upsampled to the pixels. */
const FINAL_GATHER_METHODS = ['screenProbes', 'irradianceField', 'reservoirs'] as const

/** The ways the pixels read the downsampled reservoirs (`reservoirGatherUpsampleMethod`): a jittered bilinear read that falls back to the unjittered one, a spiral of reservoirs, or the nearest reservoir alone. */
const RESERVOIR_UPSAMPLE_METHODS = ['jitteredBilinear', 'spiral', 'passthrough'] as const

/** A way of gathering the indirect light (`FINAL_GATHER_METHODS`). */
type FinalGatherMethod = (typeof FINAL_GATHER_METHODS)[number]

/** The irradiance field gather, resolved (`irradianceField*`; the world's probes are its cache, shaped by these, not by the level's row). */
export interface IrradianceFieldSettings {
  /** The levels of probes, the extent of the first in metres and the base each next one's grows by. */
  clipmaps: number
  worldExtent: number
  distributionBase: number
  /** The probes traced an image, in the cost of a whole map each. */
  budget: number
  /** The cells a side of a level, the texels a side of a probe's radiance map, of its irradiance map and of its occlusion map, and the levels of detail of the radiance. */
  gridResolution: number
  probeResolution: number
  irradianceResolution: number
  occlusionResolution: number
  mipmaps: number
  /** The probes along a side of the atlas that holds them. */
  atlasProbes: number
  /** The bias off the surface, along its normal and toward the eye, the occlusion of a probe is read at, in metres. */
  occlusionBias: number
  /** The radius of the short-range occlusion the field gathers with, in pixels. */
  shortRangeRadius: number
  /** The reductions the pixels' interpolation runs at and the probes' marks are made at (on top of it). */
  interpolateDownsample: number
  markDownsample: number
  /** Whether probes are placed where an interpolation fails for want of one, and the tile of pixels one of which reports those failures. */
  adaptivePlacement: boolean
  feedbackTile: number
  /** How the probes standing too near a surface are moved off it before they are traced (`radianceCacheIrradianceProbeOffsetMode`). */
  probeOffsetMode: (typeof PROBE_OFFSET_MODES)[number]
  /** The roughness past which a pixel's rough specular is its diffuse light. */
  maxRoughnessToEvaluateRoughSpecular: number
}

/** The octahedron's resolutions a probe may trace. */
const TRACING_RANGE = [4, 16] as const

/** The most levels of detail the probes' filtered radiance holds (`screenProbeGatherNumMips`): the border of the finest level is `2 ** levels` texels,
 *  and a probe's square of texels, the widest gather over the tracing's range plus that border, must fit the 8192 texels a texture measures
 *  on any WebGPU device (`maxTextureDimension2D`'s default). The constant bounds the option; the device bounds the view: a device
 *  whose own `maxTextureDimension2D` is smaller doubles the probes' tile, and refuses the view when the atlas still does not fit (`atlasFits`,
 *  in the screen probes' layout). The floor of log2(8192 − 16), the widest tracing, written out so that no bundle runs it. */
const MAX_GATHER_MIPS = 12

/** The values of `screenProbeDiffuseIntegralMethod`: the probes' preintegrated irradiance, the pixel's BRDF sampled over the probes' radiance, and the numerical
 *  integral over every texel of the probes it reads (which has no tile classification). */
export const DIFFUSE_INTEGRAL_METHOD = { preintegrated: 0, sampled: 1, numerical: 2 } as const

/** What the reference mode (`screenProbeReferenceMode`) takes of the other settings, whatever they say: no importance sampling, no spatial filter, no
 *  probe filtering in time, no radiance cache, no short-range occlusion, and every pixel integrated numerically. */
const REFERENCE_MODE_VALUES = {
  screenProbeImportanceSampling: false,
  screenProbeSpatialFilter: false,
  screenProbeTemporalFilterProbes: false,
  screenProbeRadianceCache: false,
  screenProbeShortRangeOcclusion: false,
  // The numerical integral, a literal held to its name by the type: a property read of the table is code a bundle that reads no setting cannot drop.
  screenProbeDiffuseIntegralMethod: 2 satisfies typeof DIFFUSE_INTEGRAL_METHOD.numerical,
} as const

/** The sides the reference mode fixes: the tile, the rays along a probe's side and the gather's texels. 32 rays along a side is a workgroup of 1024 threads a
 *  probe: a device that grants that many invocations (`maxComputeInvocationsPerWorkgroup`, which the session asks for at the adapter's) runs it; on another the kernels do
 *  not compile and the probes are refused with the reason (`ScreenProbeStore.reason`). */
const REFERENCE_MODE_SIDES = { downsample: 16, tracing: 32, gather: 8 } as const

/** The level, the probes, their filtering, their history and the short-range occlusion. */
const PLACEMENT_AND_OCCLUSION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** How a pixel gets its indirect light: from probes placed on the screen, one a tile of pixels,
     *  each tracing the screen, then the scene, then the world's bounce probes, filtered in space
     *  and time. Takes one of 'off', 'high', 'ultra', 'cinematic', true or false. @defaultValue
     *  'ultra' */
    screenProbes: choice('screenProbes', DEFAULT_SCREEN_PROBE_LEVEL, SCREEN_PROBE_LEVELS),
    /** Scale on the screen probes' rays and tiles: the rays along a probe's side follow its square
     *  root (powers of two, 4 to 16); from 6 the tiles are halved, from 4 the jitter of the probes
     *  a pixel reads is. Takes a finite number above 0. @defaultValue 1 */
    screenProbeQuality: positive('screenProbeQuality', 1),
    /** Scale on how fast the indirect light follows a change: the frames a pixel's history holds
     *  follow the inverse of its square root, read from 0.5 to 8. Takes a finite number above 0.
     *  @defaultValue 1 */
    screenProbeUpdateSpeed: positive('screenProbeUpdateSpeed', 1),
    /** Share of the uniform probes the adaptive placement may add where a tile's probes do not
     *  cover a surface; 0 places none, above 1 is allowed. Takes a finite number of at least 0.
     *  @defaultValue 0.5 */
    screenProbeAdaptiveFraction: nonNegative(
      'screenProbeAdaptiveFraction',
      SCREEN_PROBE_CONSTANTS.adaptiveFractionDefault,
    ),
    /** The side of the octahedron a probe's rays are filtered and integrated at, as a multiple of
     *  the side they are traced at, from 0.1 to 4: under 1 the whole number nearest its inverse
     *  divides the tracing side, from 1 the whole number nearest it multiplies it, to at most 16
     *  texels a side (the workgroup memory of the conversion). Takes a number from 0.1 to 4.
     *  @defaultValue 1 */
    screenProbeGatherScale: number('screenProbeGatherScale', 1, [0.1, MAX_GATHER_SCALE]),
    /** Whether a probe's ray first looks for what the last image shows (the depth pyramid and the
     *  lit image) before the world's bounce probes answer it; false, every ray is the bounce
     *  probes' alone. @defaultValue true */
    screenProbeScreenTraces: flag('screenProbeScreenTraces', true),
    /** Whether the probes' rays go where the light is: the directions are drawn by the cosine lobes
     *  of the pixels the probe stands for and by the light the last image gathered there, three
     *  rays under the minimum probability giving their place to one ray of the best, refined into
     *  four; false, the same octahedron of rays at every probe. @defaultValue true */
    screenProbeImportanceSampling: flag('screenProbeImportanceSampling', true),
    /** Whether a probe's gathered light is averaged with the four probes beside it, each weighed by
     *  its depth and by the angle its ray makes, as many passes as screenProbeSpatialFilterPasses;
     *  false, none. @defaultValue true */
    screenProbeSpatialFilter: flag('screenProbeSpatialFilter', true),
    /** Passes of the spatial filter. Takes a whole number of at least 0. @defaultValue 3 */
    screenProbeSpatialFilterPasses: count('screenProbeSpatialFilterPasses', 3, 0),
    /** The half size of the spatial filter kernel: any value above 0 runs the filter, 0 turns it
     *  off (the filter itself is the fixed neighbourhood of four probes, eight more where a probe
     *  moves). Takes a whole number of at least 0. @defaultValue 1 */
    screenProbeSpatialFilterKernel: count('screenProbeSpatialFilterKernel', 1, 0),
    /** The most radiance a ray adds to its probe: a brighter ray is scaled down to it, so that a
     *  lit pixel's glare does not flicker in the probes. Takes a finite number above 0.
     *  @defaultValue 10 */
    screenProbeMaxRayIntensity: positive('screenProbeMaxRayIntensity', 10),
    /** Whether a pixel's indirect light is blended with its history, reprojected through the last
     *  image's view; false, each image stands alone. @defaultValue true */
    screenProbeTemporal: flag('screenProbeTemporal', true),
    /** Whether the probes' history is cleared at every image, for debugging: each image then stands
     *  alone, as after a camera cut. @defaultValue false */
    screenProbeClearHistoryEveryFrame: flag('screenProbeClearHistoryEveryFrame', false),
    /** Whether the probes are the slow reference of the indirect light: tiles of 16 pixels, 32 rays
     *  along a probe's side (workgroups of 1024 threads: a device granting fewer refuses the
     *  probes), a gather side of 8, every pixel integrated numerically over the probes' radiance,
     *  and no importance sampling, spatial filter, probe filtering in time, radiance cache or
     *  short-range occlusion, whatever those settings say. @defaultValue false */
    screenProbeReferenceMode: flag('screenProbeReferenceMode', false),
    /** Whether every probe counts as moving (its history gives way and its filter reaches twelve
     *  neighbours), for debugging. @defaultValue false */
    screenProbeDebugForceTracesMoving: flag('screenProbeDebugForceTracesMoving', false),
    /** Writes over the image the number of screen probes, of the uniform ones and of the adaptive
     *  ones, for debugging (off by default); read back from the GPU a few images late.
     *  @defaultValue false */
    screenProbeGatherDebug: flag('screenProbeGatherDebug', false),
    /** Writes over the image the table of the integration's tile classification: the tiles of the
     *  simple, importance sampled and complete modes and their total, with the legend of the three,
     *  for debugging (off by default); read back from the GPU a few images late. @defaultValue
     *  false */
    screenProbeTileDebugMode: flag('screenProbeTileDebugMode', false),
    /** Draws over the image where the screen probes stand, for debugging (0 off, the default): 1 a
     *  small yellow quad at the pixel of every uniform probe and a magenta one at each adaptive
     *  probe's, 2 the adaptive probes' alone, 3 a cross and a line along the normal, ten
     *  centimetres long, at the point of every probe (yellow uniform, magenta adaptive). Takes a
     *  whole number from 0 to 3. @defaultValue 0 */
    screenProbeGatherDebugProbePlacement: integer(
      'screenProbeGatherDebugProbePlacement',
      0,
      [0, 3],
    ),
    /** Draws over the image the rays of the screen probe nearest to the cursor (to the middle of
     *  the image where none is set), for debugging (off by default): a line from the probe along
     *  each ray, as long as the distance it reached, in the colour of the radiance it brought back;
     *  a ray that hit within a centimetre of its probe is drawn red and five centimetres long.
     *  @defaultValue false */
    screenProbeGatherVisualizeTraces: flag('screenProbeGatherVisualizeTraces', false),
    /** Keeps the rays the traces view draws as they were at the image it was last updated at, so
     *  the camera can move round them, for debugging (off by default). @defaultValue false */
    screenProbeGatherVisualizeTracesFreeze: flag('screenProbeGatherVisualizeTracesFreeze', false),
    /** Whether the traces views draw their lines over everything (true, the default), or against
     *  the depth, a ray behind a surface hidden by it, as the pass of the reference that draws them
     *  with the triangle pipeline does. @defaultValue true */
    visualizeUseShaderPrintForTraces: flag('visualizeUseShaderPrintForTraces', true),
    /** Whether the debug views that colour a light (the traces views, drawn over everything) show
     *  it through the table the image is composed with, the colour grade and the display curve at
     *  the image's exposure (true, the default), or through the display's transfer alone.
     *  @defaultValue true */
    visualizeToneMap: flag('visualizeToneMap', true),
    /** The scene view the image shows, as the number of its mode: 0 (the default) none unless the
     *  diagnostic mode 'scene-visualization' is chosen, which shows mode 3; 1 the overview (the
     *  geometry normals, the reflection view and the surface cache coverage side by side, tiles of
     *  the image), 2 the performance overview (the pixels that trace dedicated reflection rays), 3
     *  the scene, 4 the reflection view (the scene as the reflections trace it, over their longest
     *  trace), 5 the surface cache coverage (pink where a mesh has cards but none covers the point,
     *  yellow where it has none), 6 the geometry normals, 7 the dedicated reflection rays, 8 the
     *  albedo, 9 the normals, 10 the emission, 11 the card weights, 12 the direct light, 13 the
     *  indirect light, 16 the direct light updates, 17 the indirect light updates, 18 and 19 the
     *  last use of the pages, 20 the tracked shadow factors of the tiles, 21 the card sharing id,
     *  24 the radiosity frames accumulated. Takes a whole number from 0 to 24. @defaultValue 0 */
    visualizeMode: integer('visualizeMode', 0, [0, 24]),
    /** Whether the scene view (visualizeMode) writes the surface cache's feedback requests, which
     *  the modes 18 and 19 (the last use of the pages) need to show anything but the oldest colour
     *  (false, the default). @defaultValue false */
    visualizeSurfaceCacheFeedback: flag('visualizeSurfaceCacheFeedback', false),
    /** Draws over the image the reflection ray of the pixel under the cursor (debugCursorX,
     *  debugCursorY; nothing where none is set), for debugging (off by default): a line from the
     *  surface along the ray, as long as the distance it reached, in the radiance it brought back
     *  as it is, with a yellow cross at its end, and the grid texel, the distance and the radiance
     *  written as text, read back from the GPU a few images late. @defaultValue false */
    reflectionVisualizeTraces: flag('reflectionVisualizeTraces', false),
    /** Draws over the image a sphere at every probe of the world's probes, for debugging (0 off,
     *  the default): 1 each coloured by the light it holds (by the irradiance it holds along the
     *  surface of the sphere, at an albedo of 0.3, where the irradiance field is the indirect
     *  light: a probe inside a surface red, one moved off the surfaces tinted green, an adaptive
     *  one cyan; by its radiance otherwise), 2 by the share of its rays that left the scene. Takes
     *  a whole number from 0 to 2. @defaultValue 0 */
    radianceCacheVisualize: integer('radianceCacheVisualize', 0, [0, 2]),
    /** The size of the spheres radianceCacheVisualize draws, as a multiple of 5% of the cell of the
     *  level they belong to (1 by default). Takes a number from 0 to 100. @defaultValue 1 */
    radianceCacheVisualizeRadiusScale: number('radianceCacheVisualizeRadiusScale', 1, [0, 100]),
    /** The level of the world's probes radianceCacheVisualize draws, the finest 0; -1 (the default)
     *  draws them all at once. Takes a whole number from -1 to 5. @defaultValue -1 */
    radianceCacheVisualizeClipmapIndex: integer('radianceCacheVisualizeClipmapIndex', -1, [
      -1,
      BOUNCE_MAX_LEVELS - 1,
    ]),
    /** Whether the 'scene-visualization' view ends its trace where the world's probes cover the eye
     *  and reads their light past it (true), or traces the whole distance (false, the default); the
     *  probes round the eye are marked for it while it is on. @defaultValue false */
    visualizeSceneTraceRadianceCache: flag('visualizeSceneTraceRadianceCache', false),
    /** Whether the 'scene-visualization' view reads the finest page of the surface cache at a hit
     *  (true, the default) or the coarse pages that are always resident. @defaultValue true */
    visualizeHiResSurface: flag('visualizeHiResSurface', true),
    /** The distance, in centimetres, the 'scene-visualization' view starts its trace at (0 by
     *  default). Takes a number from 0 to 1000. @defaultValue 0 */
    visualizeMinTraceDistance: number('visualizeMinTraceDistance', 0, [0, 1000]),
    /** The longest trace, in centimetres, of the 'scene-visualization' view (100000 by default).
     *  Takes a number from 0.01 to 1048576. @defaultValue 100000 */
    visualizeMaxTraceDistance: number('visualizeMaxTraceDistance', 100000, [0.01, 1048576]),
    /** Whether the 'scene-visualization' view traces its rays through the scene's triangles (true,
     *  the default) in place of marching the global distance field, where the scene has
     *  acceleration structures: the tiles of 8 by 8 pixels of the view are listed, a ray is listed
     *  for each pixel of them, each ray is traced through the triangles and the light of the
     *  surface cache at its hit is shown. visualizeCullingMode, visualizeMinTraceDistance and
     *  visualizeMaxTraceDistance apply to it; visualizeSceneTraceRadianceCache does not (the
     *  probes' light past the trace belongs to the march). @defaultValue true */
    visualizeHardwareRayTracing: gatedFlag('visualizeHardwareRayTracing', true, 'rayTracingEnable'),
    /** The faces the rays of the 'scene-visualization' view traced through the triangles
     *  (visualizeHardwareRayTracing) pass through: 0 (the default) none, 1 the back faces, 2 the
     *  front faces. Takes a whole number from 0 to 2. @defaultValue 0 */
    visualizeCullingMode: integer('visualizeCullingMode', 0, [0, 2]),
    /** The column of the display's pixels the debug views read as the cursor, -1 (the default) for
     *  none: the views that follow the cursor take the middle of the image for the screen probes'
     *  rays and draw nothing for the reflection rays. Takes a whole number from -1 to 16384.
     *  @defaultValue -1 */
    debugCursorX: integer('debugCursorX', -1, [-1, 16384]),
    /** The row of the display's pixels the debug views read as the cursor, -1 (the default) for
     *  none; see debugCursorX. Takes a whole number from -1 to 16384. @defaultValue -1 */
    debugCursorY: integer('debugCursorY', -1, [-1, 16384]),
    // These name the level's row by a negative value (`namedOr`): the reference's cvars of the same names, its scalability rows being the levels.
    /** Pixels along a side of the tile one probe is placed on, from 4 to 64; a negative value takes
     *  the level's row. Takes a whole number from -1 to 64. @defaultValue -1 */
    screenProbeDownsampleFactor: integer('screenProbeDownsampleFactor', -1, [
      -1,
      DOWNSAMPLE_RANGE[1],
    ]),
    /** Rays along a side of a probe's octahedron before the quality scales them, 4 to 16 (a power
     *  of two); a negative value takes the level's row. Takes a whole number from -1 to 16.
     *  @defaultValue -1 */
    screenProbeTracingResolution: integer('screenProbeTracingResolution', -1, [
      -1,
      TRACING_RANGE[1],
    ]),
    /** Adaptive probes a tile may add (4 takes a 2 by 2 sample grid, 8 a 4 by 2, 16 or more a 4 by
     *  4); a negative value takes the level's row. Takes a whole number from -1 to 64.
     *  @defaultValue -1 */
    screenProbeNumAdaptiveProbes: integer('screenProbeNumAdaptiveProbes', -1, [-1, 64]),
    /** The width, in tiles, the point a pixel reads its probes from is jittered by (halved from
     *  quality 4); a negative value takes the level's row. @defaultValue -1 */
    screenProbeFullResolutionJitterWidth: number(
      'screenProbeFullResolutionJitterWidth',
      -1,
      ANY_NUMBER,
    ),
    /** View-space slices the short-range occlusion searches a pixel along; a value under 1 takes
     *  the level's row. Takes a whole number from -1 to 16. @defaultValue -1 */
    screenProbeOcclusionSlices: integer('screenProbeOcclusionSlices', -1, [-1, 16]),
    /** How strongly occluders in front of the horizon weigh, held to 0.1 to 10; a negative value
     *  takes the level's row. Takes a number from -1 to 10. @defaultValue -1 */
    screenProbeOcclusionForegroundPower: number(
      'screenProbeOcclusionForegroundPower',
      -1,
      [-1, 10],
    ),
    /** Whether the short-range occlusion reads the depth pyramid (1, quicker, less detail on thin
     *  occluders) or the depth itself (0); a negative value takes the level's row. Takes a whole
     *  number from -1 to 1. @defaultValue -1 */
    screenProbeOcclusionPyramid: integer('screenProbeOcclusionPyramid', -1, [-1, 1]),
    /** How a probe keeps its irradiance: 'level' the level's row, 'sh3' spherical harmonics,
     *  'octahedral' an octahedral map; an occlusion applied during the integration with the bent
     *  normal always takes the harmonics. Takes one of 'level', 'sh3', 'octahedral'. @defaultValue
     *  'level' */
    screenProbeIrradianceFormat: choice(
      'screenProbeIrradianceFormat',
      'level',
      IRRADIANCE_FORMAT_CHOICES,
    ),
    /** The frames a pixel's history holds at most, from 1 (scaled by screenProbeUpdateSpeed, and a
     *  count past 15 is kept in four bits as a share of it): each new image enters at one over one
     *  plus the frames held. Takes a whole number of at least 1. @defaultValue 10 */
    screenProbeMaxFramesAccumulated: count(
      'screenProbeMaxFramesAccumulated',
      SCREEN_PROBE_CONSTANTS.maxFramesAccumulated,
      1,
    ),
    /** The directions a probe's rays turn through before they come round, from 1: each image traces
     *  each texel of the probe's octahedron through one of this many points of it, so that the
     *  history averages them. Takes a whole number of at least 1. @defaultValue 8 */
    screenProbeMaxRayDirections: count(
      'screenProbeMaxRayDirections',
      SCREEN_PROBE_CONSTANTS.rayDirections,
      1,
    ),
    /** Whether the radiance a probe's rays gathered is blended with the last image's before the
     *  spatial filter (false by default): the probe's texels read the last image's probes round
     *  where its surface stood (those on its plane, within two percent of its depth), weighed by
     *  screenProbeTemporalFilterProbesHistoryWeight. @defaultValue false */
    screenProbeTemporalFilterProbes: flag('screenProbeTemporalFilterProbes', false),
    /** The share of the last image's radiance the temporal filter of the probes keeps (0.5 by
     *  default), where the last image's probes were found round the probe: 0 is the new radiance
     *  alone, 1 the history alone; used only with screenProbeTemporalFilterProbes. @defaultValue
     *  0.5 */
    screenProbeTemporalFilterProbesHistoryWeight: number(
      'screenProbeTemporalFilterProbesHistoryWeight',
      0.5,
      ANY_NUMBER,
    ),
    /** Whether the probes keep an ambient occlusion of their own (false by default): each texel of
     *  a probe's octahedron holds how near the nearest hit its rays found there lies (its distance
     *  over screenProbeExtraAmbientOcclusionMaxDistance, to the power
     *  screenProbeExtraAmbientOcclusionExponent), filtered with the radiance, folded into the
     *  octahedron the irradiance is read from, and read by each pixel at its normal; at the
     *  integration the pixel's diffuse light is cut to the cone of open sky it leaves, with the
     *  multiple bounces of its albedo, and the directions of its rough specular are weighed by it,
     *  before the temporal pass blends them. @defaultValue false */
    screenProbeExtraAmbientOcclusion: flag('screenProbeExtraAmbientOcclusion', false),
    /** Metres: the distance of the nearest hit past which a probe texel has no extra ambient
     *  occlusion (5 by default, from 0.000001 to 10000); used only with
     *  screenProbeExtraAmbientOcclusion. Takes a number from 0.000001 to 10000. @defaultValue 5 */
    screenProbeExtraAmbientOcclusionMaxDistance: number(
      'screenProbeExtraAmbientOcclusionMaxDistance',
      5,
      [0.000001, 10000],
    ),
    /** The power the extra ambient occlusion of a probe texel is raised to (0.5 by default, from
     *  0.01 to 100): below 1 lightens it near a hit; used only with
     *  screenProbeExtraAmbientOcclusion. Takes a number from 0.01 to 100. @defaultValue 0.5 */
    screenProbeExtraAmbientOcclusionExponent: number(
      'screenProbeExtraAmbientOcclusionExponent',
      0.5,
      [0.01, 100],
    ),
    /** The levels of detail of the probes' filtered radiance, from 1 to 12 (1 by default): one
     *  texture of that many levels, each coarser level the mean of two by two texels of the one
     *  before, and the levels hold a border wide enough to read them; a pixel's rough specular
     *  reads the level its four samples' cone asks, the nearest. Takes a whole number from 1 to 12.
     *  @defaultValue 1 */
    screenProbeGatherNumMips: integer('screenProbeGatherNumMips', 1, [1, MAX_GATHER_MIPS]),
    /** Whether the material's own ambient occlusion darkens the probes' indirect light at the
     *  integration, before the temporal pass blends it, with the multiple bounces of the albedo
     *  (capped at screenProbeOcclusionMaxAlbedo) as the short-range occlusion has them; false, the
     *  material's occlusion does not reach it. @defaultValue true */
    screenProbeMaterialAO: flag('screenProbeMaterialAO', true),
    /** Whether the contact shadow the probes cannot hold is searched in the depth round each pixel
     *  (a horizon search, a level sets its slices) and applied to the indirect light; false, none.
     *  @defaultValue true */
    screenProbeShortRangeOcclusion: flag('screenProbeShortRangeOcclusion', true),
    /** How strongly the short-range occlusion applies, from 0 (none) to 1 (whole). Takes a number
     *  from 0 to 1. @defaultValue 1 */
    screenProbeOcclusionIntensity: number('screenProbeOcclusionIntensity', 1, [0, 1]),
    /** Whether the short-range occlusion is blended with its history, held to the mean and
     *  deviation of its neighbourhood (screenProbeOcclusionClampScale); false, each image stands
     *  alone. @defaultValue true */
    screenProbeOcclusionTemporal: flag('screenProbeOcclusionTemporal', true),
    /** Whether the short-range occlusion keeps the direction of the open sky it finds (the bent
     *  normal) beside its amount, over a level that allows it (ultra and cinematic do; high does
     *  not): the temporal pass accumulates both and the lighting occludes the rough specular
     *  reflection by the cone of open sky along the reflection, as a scalar occlusion cannot;
     *  false, the amount alone, the surface normal as the direction. @defaultValue true */
    screenProbeBentNormal: flag('screenProbeBentNormal', true),
    /** Whether the short-range occlusion keeps, for each slice, a bitmask of 32 sectors the samples
     *  occlude (a sample's surface given a thickness of half the foreground fraction of the pixel's
     *  depth), instead of the highest horizon of each side: a thin occluder then leaves the sectors
     *  beside it open. @defaultValue false */
    screenProbeOcclusionVisibilityBitmask: flag('screenProbeOcclusionVisibilityBitmask', false),
    /** Whether the short-range occlusion searches the depth along view-space slices for the
     *  occluded horizon (true), or integrates the hemisphere stochastically: 4 rays a pixel (8 from
     *  a quality of 2, 16 from 6), cosine distributed, each cast over the furthest depth in four
     *  steps, blocked where it meets a surface. @defaultValue true */
    screenProbeOcclusionHorizonSearch: flag('screenProbeOcclusionHorizonSearch', true),
    /** Whether the short-range occlusion also gathers the light the near surfaces of the last image
     *  give a pixel (experimental in the reference): along its slices, past the occlusion's reach
     *  to a fraction of the screen, the horizon's new surfaces add their lit colour, weighed by the
     *  share of the horizon they raise, the cosines of the two normals and a fade at the edge of
     *  the search. @defaultValue false */
    screenProbeShortRangeGI: flag('screenProbeShortRangeGI', false),
    /** The furthest the short-range global illumination reaches, as a fraction of the screen's
     *  width (0.1 by default), held between the occlusion's reach and one. @defaultValue 0.1 */
    screenProbeShortRangeGIMaxScreenFraction: number(
      'screenProbeShortRangeGIMaxScreenFraction',
      0.1,
      ANY_NUMBER,
    ),
    /** The most a sample of the short-range global illumination adds, in the pre-exposed light of
     *  the last image (5 by default): a brighter one is scaled down to it. Takes a finite number
     *  above 0. @defaultValue 5 */
    screenProbeShortRangeGIMaxRayIntensity: positive('screenProbeShortRangeGIMaxRayIntensity', 5),
    /** The relative depth thickness within which the last image's depth must agree with a sample's
     *  expected depth for the sample to give light (0.0005 by default). Takes a finite number above
     *  0. @defaultValue 0.0005 */
    screenProbeShortRangeGIHistoryDepthTestRelativeThickness: positive(
      'screenProbeShortRangeGIHistoryDepthTestRelativeThickness',
      0.0005,
    ),
    /** Scales the slope tolerance of the rays the stochastic hemisphere casts to tell a hit (0.5 by
     *  default); read only where the horizon search is off. Takes a finite number of at least 0.
     *  @defaultValue 0.5 */
    screenProbeOcclusionSlopeCompareToleranceScale: nonNegative(
      'screenProbeOcclusionSlopeCompareToleranceScale',
      0.5,
    ),
    /** The samples of the depth the horizon search takes along each side of a slice, from 1. Takes
     *  a whole number of at least 1. @defaultValue 3 */
    screenProbeOcclusionSteps: count('screenProbeOcclusionSteps', 3, 1),
    /** How much nearer to the eye than the pixel, as a share of the pixel's depth, a sample must be
     *  to count as foreground and have its occlusion rejected. Takes a finite number of at least 0.
     *  @defaultValue 0.3 */
    screenProbeOcclusionForegroundFraction: nonNegative(
      'screenProbeOcclusionForegroundFraction',
      0.3,
    ),
    /** The albedo above which the multiple bounces of the occlusion see none more (the material
     *  occlusion too): near-white surfaces keep some. Takes a finite number of at least 0.
     *  @defaultValue 0.5 */
    screenProbeOcclusionMaxAlbedo: nonNegative('screenProbeOcclusionMaxAlbedo', 0.5),
    /** How far, in deviations of its neighbourhood, the history of the occlusion may stray from the
     *  neighbourhood's mean: larger ghosts more and flickers less; zero or less, no clamp.
     *  @defaultValue 1 */
    screenProbeOcclusionClampScale: number('screenProbeOcclusionClampScale', 1, ANY_NUMBER),
    /** The most the short-range occlusion applies on the pixels of a thin double-sided sheet that
     *  transmits light (a leaf, a curtain: a material with a subsurface colour), from 0 (none) to 1
     *  (whole): their occlusion amount is mixed toward 1 by it, which stands for the light
     *  scattering through the sheet. Takes a number from -1 to 1. @defaultValue -1 */
    screenProbeOcclusionFoliageStrength: number('screenProbeOcclusionFoliageStrength', -1, [-1, 1]),
    /** Whether the short-range occlusion is applied to the light of a pixel, and the rough specular
     *  of a pixel weighed by the share of each direction it leaves open, at the integration (before
     *  the temporal blend, so that it streaks on moving objects; the history then keeps none of it,
     *  and the occlusion is searched at the reduction of the integration,
     *  screenProbeIntegrateDownsampleFactor, which it must be asked the same as); false (the
     *  default), the integration weighs nothing and the occlusion goes over the light once, where
     *  the lighting reads it. @defaultValue false */
    screenProbeShortRangeAOApplyDuringIntegration: flag(
      'screenProbeShortRangeAOApplyDuringIntegration',
      false,
    ),
    /** The reduction, 1 or 2, the short-range occlusion is searched at (the pixels of the image
     *  over a texel of it): 2 searches a fourth of the pixels and rebuilds the others from their
     *  neighbours. -1 (the default) takes the level's own (high 2, ultra and cinematic 1). Takes a
     *  whole number from -1 to 2. @defaultValue -1 */
    screenProbeShortRangeAODownsampleFactor: integer(
      'screenProbeShortRangeAODownsampleFactor',
      -1,
      [-1, 2],
    ),
    /** The reduction, 1 (the default) or 2, the integration of the probes runs at (the pixels of
     *  the image over a texel of it): 2 integrates a fourth of the pixels, one of each two by two
     *  block taken in turn over four images, which makes the pass faster but can blur some of the
     *  fine indirect light of a normal map; the temporal pass then rebuilds each pixel from the
     *  four texels round it, picked stochastically by their depth and normal. Takes a whole number
     *  from 1 to 2. @defaultValue 1 */
    screenProbeIntegrateDownsampleFactor: integer(
      'screenProbeIntegrateDownsampleFactor',
      1,
      [1, 2],
    ),
    /** Whether the integration of the probes is dispatched over lists of tiles of eight by eight
     *  pixels, one list for each of its three modes (true, the default): the simple mode takes the
     *  diffuse light over pi for the rough specular and samples nothing, the sampled mode samples
     *  the pixel's BRDF over the probes' radiance for its diffuse light where
     *  screenProbeDiffuseIntegralMethod asks it and samples the lobe of the rough specular, and the
     *  complete mode (any tile with a hair pixel) samples the whole sphere for hair; a tile with no
     *  lit pixel is cleared and integrated by none. @defaultValue true */
    screenProbeIntegrationTileClassification: flag(
      'screenProbeIntegrationTileClassification',
      true,
    ),
    /** The number of lanes of a subgroup (32 threads) that must still be marching the depth pyramid
     *  for the screen trace of a probe's ray to go on (0 by default: never given up): when fewer
     *  are left, the rays still marching give the screen up where they stopped and go on to the
     *  scene. Takes a whole number of at least 0. @defaultValue 0 */
    screenProbeScreenTracesMinimumOccupancy: count('screenProbeScreenTracesMinimumOccupancy', 0, 0),
    /** Whether a probe's ray walks the depth pyramid hierarchically, which finds thin features, or
     *  casts a ray of 16 fixed steps over the furthest depth, limited to a fifth of the screen's
     *  width, which is quicker and misses thin features and ends at the first sample behind a
     *  surface. @defaultValue true */
    screenProbeScreenTracesHZBTraversal: flag('screenProbeScreenTracesHZBTraversal', true),
    /** Whether the conversion of a probe's radiance to its harmonics sums over the subgroups of the
     *  device (32 or 64 lanes, where every subgroup has as many) instead of one thread adding the
     *  texels in turn: the same sums, added in another order. @defaultValue true */
    screenProbeFilteringWaveOps: flag('screenProbeFilteringWaveOps', true),
    /** How the diffuse light of a pixel is integrated from the probes it reads, 0 (the default), 1
     *  or 2: 0 evaluates their preintegrated irradiance at the pixel's normal (the harmonics or the
     *  octahedral map their format keeps); 1 samples the pixel's diffuse BRDF eight times over the
     *  probes' coarsest filtered radiance (noisy and slower, but the same for any shading model;
     *  hair always takes it); 2 integrates numerically over every texel of the probes (the slow
     *  reference), which has no tile classification and so runs every branch for every pixel. Takes
     *  a whole number from 0 to 2. @defaultValue 0 */
    screenProbeDiffuseIntegralMethod: integer('screenProbeDiffuseIntegralMethod', 0, [0, 2]),
  }))()

/** The scene traces, the history thresholds, the screen trace and the radiance cache. */
const TRACE_AND_CACHE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether a probe's ray the screen left is marched through the global distance field, from
     *  where the screen lost it to the reach of the probe's cell (as far as the radiance cache is
     *  asked to be traced before it is read), and, where it meets a surface, takes the light the
     *  surface cache holds there (its final lighting) — before the radiance cache answers what the
     *  march leaves; false, the screen then the radiance cache alone. @defaultValue true */
    screenProbeSceneTraces: flag('screenProbeSceneTraces', true),
    /** Metres: the furthest a probe's ray looks for a surface, from 0.0001 to 10485.76; past it the
     *  ray has left the scene. Takes a number from 0.0001 to 10485.76. @defaultValue 200 */
    screenProbeMaxTraceDistance: number(
      'screenProbeMaxTraceDistance',
      MAX_TRACE_DISTANCE_METRES,
      [0.0001, 10485.76],
    ),
    /** Metres, from 0.0001 to 1: how far off the surface a probe's scene ray starts (along the
     *  surface's normal and along the ray), and, twice, how far back from where the screen lost the
     *  ray the trace begins. Takes a number from 0.0001 to 1. @defaultValue 0.05 */
    screenProbeSurfaceBias: number('screenProbeSurfaceBias', 0.05, [0.0001, 1]),
    /** Metres: the nearest a probe's scene ray starts (from the point it leaves the surface by),
     *  from 0.0001 (the default) to 10. Takes a number from 0.0001 to 10. @defaultValue 0.0001 */
    screenProbeMinTraceDistance: number('screenProbeMinTraceDistance', 0.0001, [0.0001, 10]),
    /** The weight the plane distance of a probe, over its depth, gives in the interpolation a pixel
     *  makes between the probes round it: larger, the probes on other planes weigh nothing sooner
     *  (the exponent is this times minus ten thousand). @defaultValue 1 */
    screenProbeInterpolationDepthWeight: number(
      'screenProbeInterpolationDepthWeight',
      1,
      ANY_NUMBER,
    ),
    /** screenProbeInterpolationDepthWeight for the pixels with backface diffuse light (thin
     *  double-sided sheets that transmit light and subsurface materials) alone: foliage has many
     *  edges, so a gentler distance test spawns fewer adaptive probes, and light leaking is less
     *  visible on it. @defaultValue 0.25 */
    screenProbeInterpolationDepthWeightForFoliage: number(
      'screenProbeInterpolationDepthWeightForFoliage',
      0.25,
      ANY_NUMBER,
    ),
    /** The same weight for the probes a pixel falls back to where the first weights left none.
     *  @defaultValue 0.1 */
    screenProbeInterpolationDepthWeightFallback: number(
      'screenProbeInterpolationDepthWeightFallback',
      0.1,
      ANY_NUMBER,
    ),
    /** The relative depth difference past which a pixel's history is another surface's and is
     *  dropped (raised at the grazing angles of the surface): lower removes ghosting, raises
     *  flicker. Takes a finite number above 0. @defaultValue 0.01 */
    screenProbeHistoryDistanceThreshold: positive('screenProbeHistoryDistanceThreshold', 0.01),
    /** screenProbeHistoryDistanceThreshold for the pixels with backface diffuse light (thin
     *  double-sided sheets that transmit light and subsurface materials) alone: foliage has many
     *  edges and discontinuities, so a larger threshold keeps more of its history. Takes a finite
     *  number above 0. @defaultValue 0.03 */
    screenProbeHistoryDistanceThresholdForFoliage: positive(
      'screenProbeHistoryDistanceThresholdForFoliage',
      0.03,
    ),
    /** Whether a pixel's history is also dropped where the surface kept there faces another way
     *  than the pixel's (past screenProbeNormalThreshold): it removes the streaks a moving object
     *  leaves on the ground under it, for a little more cost. @defaultValue false */
    screenProbeRejectBasedOnNormal: flag('screenProbeRejectBasedOnNormal', false),
    /** The angle, in degrees, past which a history texel's normal is another surface's (with
     *  screenProbeRejectBasedOnNormal on). Takes a number from 0 to 180. @defaultValue 45 */
    screenProbeNormalThreshold: number('screenProbeNormalThreshold', 45, [0, 180]),
    /** The speed difference, over the probe's depth (a metre at least), from which the end of a ray
     *  counts as moving against its probe. Takes a finite number above 0. @defaultValue 0.005 */
    screenProbeRelativeSpeedThreshold: positive('screenProbeRelativeSpeedThreshold', 0.005),
    /** The share of a pixel's light that must move (rays ending on moving surfaces) for its history
     *  to give way entirely (taken as 0.001 at least). Takes a finite number above 0. @defaultValue
     *  0.1 */
    screenProbeFastUpdateFraction: positive('screenProbeFastUpdateFraction', 0.1),
    /** The most the history gives way by where the light moves, from 0 to 1: nearer 1, faster to
     *  follow the change and noisier. Takes a number from 0 to 1. @defaultValue 0.9 */
    screenProbeMaxFastUpdate: number('screenProbeMaxFastUpdate', 0.9, [0, 1]),
    /** Whether the history is held to the new light's three-by-three neighbourhood around the
     *  moving objects. @defaultValue false */
    screenProbeFastUpdateClamp: flag('screenProbeFastUpdateClamp', false),
    /** Whether the importance sampling also follows the light that reaches the probe: each
     *  direction's probability is the cosine lobes' times the light's; false, the cosine lobes
     *  alone (with screenProbeImportanceSampling on). @defaultValue true */
    screenProbeImportanceIncomingLighting: flag('screenProbeImportanceIncomingLighting', true),
    /** Whether the light the importance sampling follows is the last image's filtered probes
     *  (reprojected to where this probe stood); false, the world's bounce probes alone.
     *  @defaultValue true */
    screenProbeProbeRadianceHistory: flag('screenProbeProbeRadianceHistory', true),
    // 0.005, under the reference's 0.1: in a street the light comes from along the wall, where a surface's cosine is small, and a direction with no ray gives none; at 0.07 a wall still loses 6 % (declared, 2026-11-01).
    /** The least share of the cosine lobes, from 0 to 1, for which a ray is traced: a direction
     *  under it gives its ray to a more probable one, which is traced as four. Takes a number from
     *  0 to 1. @defaultValue 0.005 */
    screenProbeMinPdfToTrace: number('screenProbeMinPdfToTrace', 0.005, [0, 1]),
    /** The scale of the weight a neighbouring probe's depth gives its light in the spatial filter:
     *  larger, the probes on other surfaces weigh nothing sooner. Takes a finite number of at least
     *  0. @defaultValue 1000 */
    screenProbeSpatialFilterPositionWeightScale: nonNegative(
      'screenProbeSpatialFilterPositionWeightScale',
      1000,
    ),
    /** Degrees: the angle past which a neighbouring probe's ray, seen from this probe, no longer
     *  weighs in the spatial filter. Takes a number from 0.01 to 180. @defaultValue 10 */
    screenProbeSpatialFilterMaxHitAngle: number(
      'screenProbeSpatialFilterMaxHitAngle',
      10,
      [0.01, 180],
    ),
    /** The frames the history of a probe's pixels holds under which a pixel counts as disoccluded;
     *  0 turns the disocclusion filtering off. Takes a whole number of at least 0. @defaultValue
     *  4 */
    screenProbeDisocclusionMaxFrames: count('screenProbeDisocclusionMaxFrames', 4, 0),
    /** The share, from 0 to 1, of a probe's pixels that must be disoccluded for the probe to be,
     *  which relaxes its spatial filter's angle test. Takes a number from 0 to 1. @defaultValue
     *  0.4 */
    screenProbeDisocclusionFraction: number('screenProbeDisocclusionFraction', 0.4, [0, 1]),
    /** How far apart, in device depth, a screen trace's hit and the last image's depth may be for
     *  the last image's lit colour to answer the ray, times the projection's depth scale (1 under a
     *  perspective); larger keeps more hits and ghosts more. Takes a finite number above 0.
     *  @defaultValue 0.005 */
    screenProbeHistoryDepthTestThickness: positive('screenProbeHistoryDepthTestThickness', 0.005),
    /** The thickness, relative to its depth, the screen trace gives a surface it crosses (0.02 by
     *  default), times the projection's depth scale (1 under a perspective): larger finds hits
     *  behind thin edges. Takes a finite number above 0. @defaultValue 0.02 */
    screenProbeRelativeDepthThickness: positive('screenProbeRelativeDepthThickness', 0.02),
    /** The most steps the screen trace's march takes through the depth pyramid. Takes a whole
     *  number of at least 0. @defaultValue 50 */
    screenProbeMaxIterations: count('screenProbeMaxIterations', 50, 0),
    /** Whether the light a probe's ray finds beyond the screen and the near scene is read from the
     *  world's probes' radiance maps — every world probe holds the light it sees by direction,
     *  traced over its own octahedron, filtered with its neighbours and read by the eight probes
     *  round the point, as a level's row sets the map's side and the probes traced an image; false,
     *  such a ray sees the sky alone. @defaultValue true */
    screenProbeRadianceCache: flag('screenProbeRadianceCache', true),
    /** Whether the world's probes are updated at every image (their marks, the probes given back
     *  and the maps traced); false freezes them as they are, for debugging. @defaultValue true */
    screenProbeRadianceCacheUpdate: flag('screenProbeRadianceCacheUpdate', true),
    /** Whether every image updates the whole world's probes cache at no budget (every probe given
     *  back and traced anew, after the final maps and the sky's share are set to black), for
     *  debugging. @defaultValue false */
    screenProbeRadianceCacheForceFullUpdate: flag('screenProbeRadianceCacheForceFullUpdate', false),
    /** Writes over the image the update statistics of the world's probes (the probes the atlas
     *  holds out of the most it can, those holding nothing yet, those not traced since the lights
     *  changed, those refused for want of a slot, those queued this image and the cells marked),
     *  for debugging (off by default); read back from the GPU a few images late. @defaultValue
     *  false */
    screenProbeRadianceCacheStats: flag('screenProbeRadianceCacheStats', false),
    /** How far, as a multiple of the probes' nearest ray start (the diagonal of their cell), the
     *  direction a ray reads a probe by is moved onto a sphere round the probe: larger, the probes
     *  read more as if their light came from far away. Takes a finite number of at least 0.
     *  @defaultValue 1.5 */
    screenProbeRadianceCacheReprojectionRadiusScale: nonNegative(
      'screenProbeRadianceCacheReprojectionRadiusScale',
      1.5,
    ),
    /** The frames a world probe that no pixel reads any more stays in the radiance cache before it
     *  is given back (8 by default): larger, more probes are reused from one image to the next, but
     *  a pixel may filter from probes whose light is stale; 0, a probe is kept only while it is
     *  read. Takes a whole number of at least 0. @defaultValue 8 */
    screenProbeRadianceCacheFramesToKeepProbes: count(
      'screenProbeRadianceCacheFramesToKeepProbes',
      8,
      0,
    ),
    /** The factor, from 1 to 1024 (6 by default), the radiance cache's atlas is divided by for the
     *  temporary atlas the world probes one image updates are traced into: the pool over it is the
     *  most probes an image queues at a small budget (four times the budget past it). Takes a whole
     *  number from 1 to 1024. @defaultValue 6 */
    screenProbeRadianceCacheTemporaryAtlasDownsampleFactor: integer(
      'screenProbeRadianceCacheTemporaryAtlasDownsampleFactor',
      6,
      [1, 1024],
    ),
    /** Where the image casts no screen probe (the irradiance field or the light of the screen
     *  itself gathers it, the level is off, or it is the first image), the cells of the radiance
     *  cache it reads are marked from one pixel in this many along each side of the image already
     *  downsampled by screenProbeInterpolateDownsampleFactor (2 by default, from 1 to 8; the pixel
     *  turns with the frame): larger marks fewer pixels, but small geometry may flicker black.
     *  Takes a whole number from 1 to 8. @defaultValue 2 */
    screenProbeMarkDownsampleFactor: integer('screenProbeMarkDownsampleFactor', 2, [1, 8]),
    /** The downsampling, from 1 to 2 (2 by default), of the image that the cells of the radiance
     *  cache are marked from where the image casts no screen probe, before
     *  screenProbeMarkDownsampleFactor: one pixel in this many along each side, turning with the
     *  frame. Takes a whole number from 1 to 2. @defaultValue 2 */
    screenProbeInterpolateDownsampleFactor: integer(
      'screenProbeInterpolateDownsampleFactor',
      2,
      [1, 2],
    ),
  }))()

/** The radiance cache's settings. */
const RADIANCE_CACHE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the translucent surfaces mark the cells of the radiance cache they read: their
     *  meshes are drawn once more, at the image downsampled by
     *  screenProbeTranslucencyReflectionsMarkDownsampleFactor, and each fragment marks the cells
     *  round its point, so that a pane in front of a cell no opaque pixel reads still finds its
     *  probes; false, only the opaque surfaces mark and a translucent surface may read probes that
     *  were never traced. @defaultValue true */
    screenProbeTranslucencyReflectionsRadianceCache: flag(
      'screenProbeTranslucencyReflectionsRadianceCache',
      true,
    ),
    /** The factor, from 1 to 64 (4 by default; a power of two advised), the image is downsampled by
     *  for the translucent surfaces to mark the radiance cache from: larger marks fewer fragments
     *  but leaves cells of small panes unmarked; smaller costs more fragments. Takes a whole number
     *  from 1 to 64. @defaultValue 4 */
    screenProbeTranslucencyReflectionsMarkDownsampleFactor: integer(
      'screenProbeTranslucencyReflectionsMarkDownsampleFactor',
      4,
      [1, 64],
    ),
    /** Whether a translucent fragment hidden behind the opaque surfaces, by the depth pyramid,
     *  marks nothing in the radiance cache; false, it marks the cells even behind a wall.
     *  @defaultValue true */
    screenProbeTranslucencyReflectionsHizOcclusionTest: flag(
      'screenProbeTranslucencyReflectionsHizOcclusionTest',
      true,
    ),
    /** Probes, from 0.001 to 16 (4 by default): the width of the dithered transition at the edge of
     *  a level of the radiance cache over which a translucent surface moves its mark from the level
     *  to the next coarser one. Takes a number from 0.001 to 16. @defaultValue 4 */
    screenProbeTranslucencyReflectionsClipmapFadeSize: number(
      'screenProbeTranslucencyReflectionsClipmapFadeSize',
      4,
      [0.001, 16],
    ),
    /** Whether a world probe's radiance is averaged, texel by texel, with its six neighbours' —
     *  each weighed by the angle its ray makes and by whether a surface stands between the two
     *  probes — when it is traced; false, as traced. @defaultValue true */
    screenProbeRadianceCacheSpatialFilter: flag('screenProbeRadianceCacheSpatialFilter', true),
    /** Whether the trace tiles of the world's probes are ordered by the direction they trace, in
     *  groups of 64 tiles, before they are traced, so that the rays of a subgroup point the same
     *  way (false by default, as the reference). @defaultValue false */
    screenProbeRadianceCacheSortTraceTiles: flag('screenProbeRadianceCacheSortTraceTiles', false),
    /** Radians: the angle past which a neighbouring world probe's ray, seen from this probe, no
     *  longer weighs in the radiance filter; larger filters nearby features and leaks more. Takes a
     *  finite number of radians above 0. @defaultValue 0.2 */
    screenProbeRadianceCacheFilterHitAngle: positive(
      'screenProbeRadianceCacheFilterHitAngle',
      0.2,
      'a finite number of radians above 0',
    ),
    /** How densely a world probe's radiance map is traced: automatic (the default), tile by tile at
     *  the resolution the screen probes' pixels ask for in that direction (a tile whose direction
     *  their cosine lobes weigh above screenProbeRadianceCacheSupersampleTileBrdfThreshold is
     *  traced at twice the resolution, and again at four times within the supersample distance),
     *  half the side where no screen probe's pixels reach the probe; full, the whole side for every
     *  probe; half, half the side; supersampled, twice the side, averaged down. Takes one of
     *  'automatic', 'half', 'full', 'supersampled'. @defaultValue 'automatic' */
    screenProbeRadianceCacheTraceTiles: choice(
      'screenProbeRadianceCacheTraceTiles',
      'automatic',
      RADIANCE_TRACE_TILES,
    ),
    /** From 0 (the default is 0.1): the value of the screen probes' cosine lobes in a direction (0
     *  to 1) above which a tile of a world probe's radiance map is traced at twice the resolution,
     *  so that the directions the pixels read most are the best sampled; read only with
     *  screenProbeRadianceCacheTraceTiles automatic. Takes a finite number of at least 0.
     *  @defaultValue 0.1 */
    screenProbeRadianceCacheSupersampleTileBrdfThreshold: nonNegative(
      'screenProbeRadianceCacheSupersampleTileBrdfThreshold',
      0.1,
    ),
    /** Metres: the probes further than this from the eye are always traced at half a side. Takes a
     *  finite number of at least 0. @defaultValue 40 */
    screenProbeRadianceCacheDownsampleDistance: nonNegative(
      'screenProbeRadianceCacheDownsampleDistance',
      40,
    ),
    /** Metres: only the probes nearer the eye than this may be supersampled; zero or less, none.
     *  @defaultValue -1 */
    screenProbeRadianceCacheSupersampleDistance: number(
      'screenProbeRadianceCacheSupersampleDistance',
      -1,
      ANY_NUMBER,
    ),
    /** The levels of detail of the radiance cache's maps, from 1 to 3: a ray's cone wider than a
     *  texel of the map reads a coarser level (each half the side of the one before), so that the
     *  maps' texels are not aliased; 1 keeps the whole side alone. Takes a whole number from 1 to
     *  3. @defaultValue 1 */
    screenProbeRadianceCacheMipmaps: integer('screenProbeRadianceCacheMipmaps', 1, [1, 3]),
    /** Whether the radiance cache keeps the sky apart from the light: each texel holds, beside the
     *  light the rays found on surfaces, the share of its ray that left the scene, which the reader
     *  fills with the sky itself in that direction (the sky then follows the current sun without
     *  the maps being traced again); false, the sky is in the light. @defaultValue false */
    screenProbeRadianceCacheSkyVisibility: flag('screenProbeRadianceCacheSkyVisibility', false),
    /** Whether a world probe's rays are cast through the scene's triangles (where the scene has
     *  acceleration structures, once the program is compiled) instead of marched through the global
     *  distance field: from the nearest a ray starts at, to the probes' reach less
     *  hardwareRayTracingPullbackBias, passing the translucent primitives and culling no face; the
     *  light of a hit is the surface cache's, read at its point from the cards of the placement it
     *  met with surfaceCacheHardwareRayTracingSurfaceCacheSamplingDepthBias, the back of a
     *  one-sided primitive bringing none; a ray that hits nothing leaves the scene, and one that
     *  stopped after surfaceCacheHardwareRayTracingMaxIterations triangles without a hit is a black
     *  hit. @defaultValue true */
    screenProbeRadianceCacheHardwareRayTracing: gatedFlag(
      'screenProbeRadianceCacheHardwareRayTracing',
      true,
      'rayTracingEnable',
    ),
    /** Metres: the pull-back bias every ray cast through the scene's triangles shares (0.08 by
     *  default, 8 centimetres): how far short of the probes' reach a world probe's ray ends (with
     *  screenProbeRadianceCacheHardwareRayTracing), and how far nearer than where the screen lost
     *  it a screen probe's ray resumes (with screenProbeHardwareRayTracing). Takes a finite number
     *  of at least 0. @defaultValue 0.08 */
    hardwareRayTracingPullbackBias: nonNegative('hardwareRayTracingPullbackBias', 0.08),
    /** Whether the rays the screen left are cast through the scene's triangles (where the scene has
     *  acceleration structures, once the program is compiled) instead of marched through the global
     *  distance field (with screenProbeSceneTraces on): from where the screen lost the ray, pulled
     *  back by hardwareRayTracingPullbackBias, to the reach of the probe's cell, off the probe's
     *  surface along its normal by screenProbeHardwareRayTracingNormalBias (the normal turned
     *  toward the ray on a thin double-sided sheet) and no nearer along the ray than
     *  screenProbeHardwareRayTracingBias (screenProbeHardwareRayTracingHairBias for a hair pixel),
     *  passing the translucent primitives and avoiding the geometry the ray starts on as
     *  surfaceCacheHardwareRayTracingAvoidSelfIntersections says; the light of a hit is the surface
     *  cache's, read at its point from the cards of the placement it met with
     *  surfaceCacheHardwareRayTracingSurfaceCacheSamplingDepthBias, nothing from a hit nearer than
     *  surfaceCacheHardwareRayTracingMinTraceDistanceToSampleSurfaceCache nor from the back of a
     *  one-sided primitive, dithered into the ray's word; a ray that stopped after
     *  surfaceCacheHardwareRayTracingMaxIterations triangles without a hit is a black hit; the rays
     *  that hit nothing are answered by the radiance cache. @defaultValue true */
    screenProbeHardwareRayTracing: gatedFlag(
      'screenProbeHardwareRayTracing',
      true,
      'rayTracingEnable',
    ),
    /** Metres: the nearest along its direction a screen probe's ray through the scene's triangles
     *  starts (0.001 by default, a tenth of a centimetre); used only with
     *  screenProbeHardwareRayTracing. Takes a finite number of at least 0. @defaultValue 0.001 */
    screenProbeHardwareRayTracingBias: nonNegative('screenProbeHardwareRayTracingBias', 0.001),
    /** Metres: how far off its surface, along the probe's normal, a screen probe's ray through the
     *  scene's triangles starts (0.001 by default); used only with screenProbeHardwareRayTracing.
     *  Takes a finite number of at least 0. @defaultValue 0.001 */
    screenProbeHardwareRayTracingNormalBias: nonNegative(
      'screenProbeHardwareRayTracingNormalBias',
      0.001,
    ),
    /** Whether the short-range occlusion (and its bent normal) is cast through the scene's
     *  triangles, where the scene has acceleration structures and once the program is compiled, in
     *  place of the horizon search or the screen's rays (false by default): a pixel casts four
     *  rays, eight from a screen probe quality of 2, sixteen from 6, cosine distributed over its
     *  hemisphere as far as two tiles of pixels of the image's width at its depth, the first hit of
     *  any opaque surface blocking one; the short-range global illumination is then not gathered.
     *  @defaultValue false */
    screenProbeShortRangeAOHardwareRayTracing: gatedFlag(
      'screenProbeShortRangeAOHardwareRayTracing',
      false,
      'rayTracingEnable',
    ),
    /** Metres: how far off its surface, along the pixel's normal, a ray of the short-range
     *  occlusion through the scene's triangles starts (0.001 by default, a tenth of a centimetre);
     *  used only with screenProbeShortRangeAOHardwareRayTracing. Takes a finite number of at least
     *  0. @defaultValue 0.001 */
    screenProbeShortRangeAOHardwareRayTracingNormalBias: nonNegative(
      'screenProbeShortRangeAOHardwareRayTracingNormalBias',
      0.001,
    ),
    /** Metres: the nearest along its direction a ray through the scene's triangles starts from a
     *  hair pixel (0.02 by default), where the triangles heavily mismatch the surface drawn; used
     *  only with screenProbeHardwareRayTracing. Takes a finite number of at least 0. @defaultValue
     *  0.02 */
    screenProbeHardwareRayTracingHairBias: nonNegative(
      'screenProbeHardwareRayTracingHairBias',
      0.02,
    ),
    /** Whether a screen trace's hit on a thin double-sided sheet that transmits light (a leaf, a
     *  curtain: a material with a subsurface colour) is dropped, so the ray goes on to the next
     *  stage; true by default, which avoids the aliasing of high-frequency foliage. @defaultValue
     *  true */
    screenProbeSkipFoliageHits: flag('screenProbeSkipFoliageHits', true),
    /** Whether a screen trace's hit on a hair pixel is dropped, so the ray goes on to the next
     *  stage; false by default. @defaultValue false */
    screenProbeSkipHairHits: flag('screenProbeSkipHairHits', false),
    /** Whether a screen trace's hit on an unlit surface is dropped, so the ray goes on to the next
     *  stage; false by default. @defaultValue false */
    screenProbeSkipUnlitHits: flag('screenProbeSkipUnlitHits', false),
    /** Metres: how far along its direction a screen probe's ray from a hair pixel starts (0.02 by
     *  default, two centimetres), where hair is complex geometry that needs a bias of its own; used
     *  only with screenProbeScreenTraces. Takes a finite number of at least 0. @defaultValue
     *  0.02 */
    screenProbeScreenTracesHairBias: nonNegative('screenProbeScreenTracesHairBias', 0.02),
    /** The scale of the thickness the screen trace gives the depth buffer's surfaces at a pixel
     *  whose surface has no distance field to resume a ray behind it (2 by default; 1 where it has
     *  one): larger treats those surfaces as thicker; used only where the image's rays are not cast
     *  through the scene's triangles (screenProbeHardwareRayTracing off, or the scene without
     *  acceleration structures or its program not yet compiled), which make it 1 for every pixel.
     *  Takes a finite number above 0. @defaultValue 2 */
    screenProbeThicknessScaleWithoutField: positive('screenProbeThicknessScaleWithoutField', 2),
    /** The linear steps taken along the ray past a screen hit, from 0 to 64 (4 by default), that
     *  look for a thin feature in front of it and drop the hit if one is found; used only where
     *  foliage hits are not skipped (screenProbeSkipFoliageHits off), else 0. Takes a whole number
     *  from 0 to 64. @defaultValue 4 */
    screenProbeThicknessCertaintySteps: integer('screenProbeThicknessCertaintySteps', 4, [0, 64]),
    /** Whether the pixels of a thin double-sided sheet that transmits light (a leaf, a curtain: a
     *  material with a subsurface colour) gather the light along their backface from the probes,
     *  accumulated like the front's and lit on the subsurface colour, over a level that allows it
     *  (ultra and cinematic do; high does not); false, or at a level that does not, the back of the
     *  sheet reads the sky light's irradiance. @defaultValue true */
    screenProbeTwoSidedFoliageBackfaceDiffuse: flag(
      'screenProbeTwoSidedFoliageBackfaceDiffuse',
      true,
    ),
    /** The roughness the sky light is read at for the light that leaks onto the surfaces a probe's
     *  ray finds (0.3 by default): 0 gives the sky unfiltered, larger values hide its features in
     *  the leaking. @defaultValue 0.3 */
    screenProbeSkylightLeakingRoughness: number(
      'screenProbeSkylightLeakingRoughness',
      0.3,
      ANY_NUMBER,
    ),
    /** Metres: the distance of a probe's ray hit at which the sky light leaks onto it whole (10 by
     *  default; the share grows linearly from the probe's surface), held to the furthest a ray
     *  looks (screenProbeMaxTraceDistance); used only where reflectionSkylightLeaking is above 0.
     *  Takes a number from 0.001 to 10485.76. @defaultValue 10 */
    screenProbeFullSkylightLeakingDistance: number(
      'screenProbeFullSkylightLeakingDistance',
      10,
      [0.001, 10485.76],
    ),
    /** Whether the height fog is laid over the light the probes' rays bring back from the scene, as
     *  it is over the reflections' rays (false by default: the effect is usually less noticeable
     *  than on the reflections, and in a heavily fogged scene it mismatches the direct lighting,
     *  the sky lighting being removed). @defaultValue false */
    screenProbeHeightFogOnGI: flag('screenProbeHeightFogOnGI', false),
    /** The roughness past which a pixel's rough specular reflection is the diffuse light over pi
     *  instead of four samples of its GGX lobe in the probes' radiance (blended over the 0.2 below
     *  it); a pixel whose reflection is traced whole takes the diffuse light too. @defaultValue
     *  0.8 */
    screenProbeMaxRoughnessToEvaluateRoughSpecular: number(
      'screenProbeMaxRoughnessToEvaluateRoughSpecular',
      0.8,
      ANY_NUMBER,
    ),
    /** The same roughness for the pixels of a thin double-sided sheet that transmits light (a leaf,
     *  a curtain). @defaultValue -1 */
    screenProbeMaxRoughnessToEvaluateRoughSpecularForFoliage: number(
      'screenProbeMaxRoughnessToEvaluateRoughSpecularForFoliage',
      -1,
      ANY_NUMBER,
    ),
    /** From 0 on, the temporal index of the probes' jitter, of the directions of their rays and of
     *  the history they read is this index held, for debugging and to inspect the sampling patterns
     *  (-1 by default: it moves with the image). Takes a whole number from -1 to 2147483647.
     *  @defaultValue -1 */
    screenProbeFixedJitterIndex: integer('screenProbeFixedJitterIndex', -1, [-1, INT32_RANGE[1]]),
    /** From 0 on, the frame index the noise of the probes' screen trace, of the short-range
     *  occlusion and of the last blend of the light is drawn at is this index held, for debugging
     *  (-1 by default: it moves with the image; stochasticLightingFixedStateFrameIndex wins over
     *  it). Takes a whole number from -1 to 2147483647. @defaultValue -1 */
    screenProbeFixedStateFrameIndex: integer('screenProbeFixedStateFrameIndex', -1, [
      -1,
      INT32_RANGE[1],
    ]),
    /** From 0 on, the frame index the noise of the stochastic lighting is drawn at is this index
     *  held, for debugging (-1 by default: it moves with the image): the pixels' history test and
     *  the texel of the occlusion each pixel reads. Takes a whole number from -1 to 2147483647.
     *  @defaultValue -1 */
    stochasticLightingFixedStateFrameIndex: integer('stochasticLightingFixedStateFrameIndex', -1, [
      -1,
      INT32_RANGE[1],
    ]),
  }))()

/** The irradiance field gather's settings. */
const IRRADIANCE_FIELD_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    // The irradiance field gather (`finalGatherMethod` 'irradianceField'): the reference's `r.Lumen.IrradianceFieldGather.*`, distances in metres where it has centimetres.
    /** How the indirect light of the opaque surfaces is gathered: 'screenProbes' (the default),
     *  probes placed on the screen that trace the screen and the scene, filtered in space and time,
     *  or 'irradianceField', the world's probes placed round the pixels, their irradiance and
     *  occlusion precomputed, interpolated to the pixels: quicker, lower quality, or 'reservoirs',
     *  one ray a tile of pixels through the scene's triangles whose hit is kept in a reservoir
     *  resampled in time and space and upsampled to the pixels: needs the scene traces and their
     *  hardware ray tracing. Takes one of 'screenProbes', 'irradianceField', 'reservoirs'.
     *  @defaultValue 'screenProbes' */
    finalGatherMethod: choice('finalGatherMethod', 'screenProbes', FINAL_GATHER_METHODS),
    /** The levels of probes of the irradiance field, from 1 (4 by default); each is wider than the
     *  one before by irradianceFieldClipmapDistributionBase. Takes a whole number from 1 to 6.
     *  @defaultValue 4 */
    irradianceFieldNumClipmaps: integer('irradianceFieldNumClipmaps', 4, [1, BOUNCE_MAX_LEVELS]),
    /** The extent of the first level of the irradiance field, in metres (50 by default). Takes a
     *  number from 0.01 to 1000000. @defaultValue 50 */
    irradianceFieldClipmapWorldExtent: number('irradianceFieldClipmapWorldExtent', 50, [0.01, 1e6]),
    /** The base of the power that sizes each next level of the irradiance field against the first
     *  (2 by default). Takes a number from 1 to 16. @defaultValue 2 */
    irradianceFieldClipmapDistributionBase: number(
      'irradianceFieldClipmapDistributionBase',
      2,
      [1, 16],
    ),
    /** The probes of the irradiance field traced each image, in the cost of a whole map each (100
     *  by default). Takes a whole number of at least 0. @defaultValue 100 */
    irradianceFieldNumProbesToTraceBudget: count('irradianceFieldNumProbesToTraceBudget', 100, 0),
    /** The cells a side of a level of the irradiance field's probe placement grid, from 1 to 256
     *  (64 by default). Takes a whole number from 1 to 256. @defaultValue 64 */
    irradianceFieldGridResolution: integer('irradianceFieldGridResolution', 64, [1, 256]),
    /** The texels a side of a probe's radiance map in the irradiance field, 8 to 64 (16 by
     *  default): the rays traced for a probe are its square. Takes a whole number from 8 to 64.
     *  @defaultValue 16 */
    irradianceFieldProbeResolution: integer('irradianceFieldProbeResolution', 16, [8, 64]),
    /** The texels a side of a probe's irradiance map in the irradiance field (6 by default). Takes
     *  a whole number from 1 to 32. @defaultValue 6 */
    irradianceFieldIrradianceProbeResolution: integer(
      'irradianceFieldIrradianceProbeResolution',
      6,
      [1, 32],
    ),
    /** The texels a side of a probe's occlusion map in the irradiance field (16 by default). Takes
     *  a whole number from 1 to 64. @defaultValue 16 */
    irradianceFieldOcclusionProbeResolution: integer(
      'irradianceFieldOcclusionProbeResolution',
      16,
      [1, 64],
    ),
    /** The levels of detail of the radiance maps of the irradiance field, 1 to 3 (3 by default).
     *  Takes a whole number from 1 to 3. @defaultValue 3 */
    irradianceFieldNumMipmaps: integer('irradianceFieldNumMipmaps', 3, [1, 3]),
    /** The probes along a side of the irradiance field's atlas, 1 to 255 (128 by default): the
     *  memory the field holds; past it the cells go unanswered. Takes a whole number from 1 to 255.
     *  @defaultValue 128 */
    irradianceFieldProbeAtlasResolutionInProbes: integer(
      'irradianceFieldProbeAtlasResolutionInProbes',
      128,
      [1, 255],
    ),
    /** The bias off the surface, along its normal and toward the viewer, the occlusion of a probe
     *  is read at to avoid self-occlusion, as a share of three quarters of a cell (0.8 by default).
     *  Takes a number from 0 to 100. @defaultValue 0.8 */
    irradianceFieldProbeOcclusionBias: number('irradianceFieldProbeOcclusionBias', 0.8, [0, 100]),
    /** The radius of the short-range occlusion the irradiance field gathers with, in pixels (32 by
     *  default). Takes a number from 0 to 4096. @defaultValue 32 */
    irradianceFieldShortRangeAORadius: number('irradianceFieldShortRangeAORadius', 32, [0, 4096]),
    /** The reduction the irradiance field is interpolated and shaded at, 1 or 2 (2 by default).
     *  Takes a whole number from 1 to 2. @defaultValue 2 */
    irradianceFieldInterpolateDownsampleFactor: integer(
      'irradianceFieldInterpolateDownsampleFactor',
      2,
      [1, 2],
    ),
    /** The reduction, on top of the interpolation's, the pixels mark the irradiance field's probes
     *  at, 1 to 8 (2 by default): too high and small geometry flickers black. Takes a whole number
     *  from 1 to 8. @defaultValue 2 */
    irradianceFieldMarkProbesDownsampleFactor: integer(
      'irradianceFieldMarkProbesDownsampleFactor',
      2,
      [1, 8],
    ),
    /** Whether the irradiance field places probes where an interpolation fails for want of an
     *  unoccluded one (false by default). @defaultValue false */
    irradianceFieldAdaptivePlacement: flag('irradianceFieldAdaptivePlacement', false),
    /** One pixel in every tile of this many pixels a side reports the interpolation failures of the
     *  adaptive placement, 1 to 256 (8 by default). Takes a whole number from 1 to 256.
     *  @defaultValue 8 */
    irradianceFieldAdaptivePlacementFeedbackTileSize: integer(
      'irradianceFieldAdaptivePlacementFeedbackTileSize',
      8,
      [1, 256],
    ),
    /** How the irradiance field's probes are moved off the surfaces they stand too near before they
     *  are traced: gbuffer (the default), toward the ideal place the image's pixels near the probe
     *  show (a fifth along their normal, four fifths toward the eye, a quarter of a cell off the
     *  surface), averaged, within a quarter of a cell of the cell's centre; globalDistanceField, to
     *  the best of 64 places within a quarter of a cell round a probe that stands within a
     *  twentieth of a cell of a surface of the global distance field; none, probes stay on their
     *  cell's centre. Takes one of 'none', 'gbuffer', 'globalDistanceField'. @defaultValue
     *  'gbuffer' */
    radianceCacheIrradianceProbeOffsetMode: choice(
      'radianceCacheIrradianceProbeOffsetMode',
      'gbuffer',
      PROBE_OFFSET_MODES,
    ),
    /** The roughness past which a pixel of the irradiance field takes its diffuse light as its
     *  rough specular (0.8 by default). @defaultValue 0.8 */
    irradianceFieldMaxRoughnessToEvaluateRoughSpecular: number(
      'irradianceFieldMaxRoughnessToEvaluateRoughSpecular',
      0.8,
      ANY_NUMBER,
    ),
  }))()

/** The reservoir gather's settings (`finalGatherMethod` 'reservoirs'): the reference's reservoir gather variables, with their defaults; distances in metres where it has centimetres. */
const RESERVOIR_GATHER_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The reduction from the image at which a ray is traced and a reservoir made and resampled,
     *  from 1 to 8 (2 by default): the main cost of the reservoir gather. Takes a whole number from
     *  1 to 8. @defaultValue 2 */
    reservoirGatherDownsampleFactor: integer('reservoirGatherDownsampleFactor', 2, [1, 8]),
    /** When 0 or more, the frame index every random number of the reservoir gather is drawn with,
     *  to debug (-1 by default: the image number). Takes a whole number from -1 to 2147483647.
     *  @defaultValue -1 */
    reservoirGatherFixedJitterIndex: integer('reservoirGatherFixedJitterIndex', -1, [
      -1,
      INT32_RANGE[1],
    ]),
    /** Whether each reservoir is merged with the reservoirs of the last image round where its
     *  surface stood (true by default). @defaultValue true */
    reservoirGatherTemporalResampling: flag('reservoirGatherTemporalResampling', true),
    /** Every this many images (0, the default, never) the last image's reservoirs are validated:
     *  their rays are traced again, and a reservoir whose hit moved is dropped, one whose light
     *  changed is weighed down. Takes a whole number from 0 to 2147483647. @defaultValue 0 */
    reservoirGatherValidateTemporalReservoirsEveryNFrames: integer(
      'reservoirGatherValidateTemporalReservoirsEveryNFrames',
      0,
      [0, INT32_RANGE[1]],
    ),
    /** Whether the reservoirs of the last image are discarded, once, at the image it is turned on
     *  (false by default). @defaultValue false */
    reservoirGatherTemporalResamplingResetHistory: flag(
      'reservoirGatherTemporalResamplingResetHistory',
      false,
    ),
    /** Whether each reservoir is merged with the reservoirs round it (true by default).
     *  @defaultValue true */
    reservoirGatherSpatialResampling: flag('reservoirGatherSpatialResampling', true),
    /** The passes of the spatial resampling, 0 to 16 (2 by default). Takes a whole number from 0 to
     *  16. @defaultValue 2 */
    reservoirGatherSpatialResamplingNumPasses: integer(
      'reservoirGatherSpatialResamplingNumPasses',
      2,
      [0, 16],
    ),
    /** The neighbours each reservoir takes in a spatial pass (4 by default). Takes a whole number
     *  from 0 to 64. @defaultValue 4 */
    reservoirGatherSpatialResamplingNumSamples: integer(
      'reservoirGatherSpatialResamplingNumSamples',
      4,
      [0, 64],
    ),
    /** The radius of the spatial resampling, as a fraction of the reservoir view's width (0.05 by
     *  default). Takes a finite number of at least 0. @defaultValue 0.05 */
    reservoirGatherSpatialResamplingKernelRadius: nonNegative(
      'reservoirGatherSpatialResamplingKernelRadius',
      0.05,
    ),
    /** The largest angle in degrees between the normals of two reservoirs that are merged (25 by
     *  default). Takes a number from 0 to 180. @defaultValue 25 */
    reservoirGatherResamplingAngleThreshold: number(
      'reservoirGatherResamplingAngleThreshold',
      25,
      [0, 180],
    ),
    /** The largest relative depth difference between two reservoirs that are merged (0.01 by
     *  default). Takes a finite number of at least 0. @defaultValue 0.01 */
    reservoirGatherResamplingDepthErrorThreshold: nonNegative(
      'reservoirGatherResamplingDepthErrorThreshold',
      0.01,
    ),
    /** The length, as a fraction of the screen, of the screen trace that checks the hit of a
     *  neighbour's reservoir is not hidden from the pixel before it is merged (0.2 by default); 0
     *  checks nothing. Takes a finite number of at least 0. @defaultValue 0.2 */
    reservoirGatherSpatialResamplingOcclusionScreenTraceDistance: nonNegative(
      'reservoirGatherSpatialResamplingOcclusionScreenTraceDistance',
      0.2,
    ),
    /** The most light a ray brings back, in the pre-exposed units of the image (100 by default); a
     *  brighter one is scaled down to it, which keeps fireflies away. Takes a finite number of at
     *  least 0. @defaultValue 100 */
    reservoirGatherMaxRayIntensity: nonNegative('reservoirGatherMaxRayIntensity', 100),
    /** How a pixel reads the reservoirs: 'spiral' (the default) takes samples along a spiral of
     *  them, 'jitteredBilinear' a bilinear read at a jittered place that falls back to the
     *  unjittered one, 'passthrough' the nearest reservoir alone (for debugging; it computes no
     *  variance, so the bilateral filter blurs only the disocclusions the accumulation finds).
     *  Takes one of 'jitteredBilinear', 'spiral', 'passthrough'. @defaultValue 'spiral' */
    reservoirGatherUpsampleMethod: choice(
      'reservoirGatherUpsampleMethod',
      'spiral',
      RESERVOIR_UPSAMPLE_METHODS,
    ),
    /** The radius of the upsampling, in reservoir texels (3 by default). Takes a finite number of
     *  at least 0. @defaultValue 3 */
    reservoirGatherUpsampleKernelSize: nonNegative('reservoirGatherUpsampleKernelSize', 3),
    /** The reservoirs the 'spiral' upsampling takes, from 1 (16 by default). Takes a whole number
     *  from 1 to 64. @defaultValue 16 */
    reservoirGatherUpsampleNumSamples: integer('reservoirGatherUpsampleNumSamples', 16, [1, 64]),
    /** Whether the pixels' light is accumulated over the images (true by default). @defaultValue
     *  true */
    reservoirGatherTemporal: flag('reservoirGatherTemporal', true),
    /** Whether the pixels' accumulated light is discarded at every image, for debugging (false by
     *  default). @defaultValue false */
    reservoirGatherClearHistoryEveryFrame: flag('reservoirGatherClearHistoryEveryFrame', false),
    /** The relative depth difference past which the last image's light is not taken for the pixel's
     *  (0.005 by default): lower follows moving objects closely, higher flickers less. Takes a
     *  finite number of at least 0. @defaultValue 0.005 */
    reservoirGatherTemporalDistanceThreshold: nonNegative(
      'reservoirGatherTemporalDistanceThreshold',
      0.005,
    ),
    /** The images a pixel's light accumulates over at most (10 by default, scaled by the global
     *  illumination update speed): lower follows a change of the lighting faster, higher is
     *  steadier. Takes a finite number above 0. @defaultValue 10 */
    reservoirGatherTemporalMaxFramesAccumulated: positive(
      'reservoirGatherTemporalMaxFramesAccumulated',
      10,
    ),
    /** Whether a bilateral filter blurs the accumulated light where it is still noisy, the last
     *  step of the reservoir gather (true by default). @defaultValue true */
    reservoirGatherBilateralFilter: flag('reservoirGatherBilateralFilter', true),
    /** The radius of the bilateral filter, as a fraction of the view's width (0.002 by default).
     *  Takes a finite number of at least 0. @defaultValue 0.002 */
    reservoirGatherBilateralFilterSpatialKernelRadius: nonNegative(
      'reservoirGatherBilateralFilterSpatialKernelRadius',
      0.002,
    ),
    /** The samples the bilateral filter takes, 1 to 16 (8 by default; twice as many where the pixel
     *  is very noisy). Takes a whole number from 1 to 16. @defaultValue 8 */
    reservoirGatherBilateralFilterNumSamples: integer(
      'reservoirGatherBilateralFilterNumSamples',
      8,
      [1, 16],
    ),
    /** The scale of the filter's weight on the distance of a sample's surface from the pixel's
     *  plane (10000 by default). Takes a finite number of at least 0. @defaultValue 10000 */
    reservoirGatherBilateralFilterDepthWeightScale: nonNegative(
      'reservoirGatherBilateralFilterDepthWeightScale',
      10000,
    ),
    /** The scale of the angle between two normals at which the filter stops weighing a sample (0.2
     *  by default). Takes a finite number above 0. @defaultValue 0.2 */
    reservoirGatherBilateralFilterNormalAngleThresholdScale: positive(
      'reservoirGatherBilateralFilterNormalAngleThresholdScale',
      0.2,
    ),
    /** The variance of the upsampled light above which a pixel is blurred twice as wide (0.5 by
     *  default). Takes a finite number of at least 0. @defaultValue 0.5 */
    reservoirGatherBilateralFilterStrongBlurVarianceThreshold: nonNegative(
      'reservoirGatherBilateralFilterStrongBlurVarianceThreshold',
      0.5,
    ),
    /** Whether the reservoir gather adds a short-range, full-resolution occlusion (the contact
     *  shadows its spatial filtering lacks) to its light (true by default; it needs the short-range
     *  occlusion screenProbeShortRangeOcclusion on, and follows its reduction and strength).
     *  @defaultValue true */
    reservoirGatherShortRangeAO: flag('reservoirGatherShortRangeAO', true),
    /** The reach of that short-range occlusion, as a fraction of the screen width, 0 to 1 (0.02 by
     *  default). Takes a number from 0 to 1. @defaultValue 0.02 */
    reservoirGatherShortRangeAOMaxScreenTraceFraction: number(
      'reservoirGatherShortRangeAOMaxScreenTraceFraction',
      0.02,
      [0, 1],
    ),
  }))()

/** The screen probes' settings by field, each with its default; `'ultra'` the level. */
export const SCREEN_PROBE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    ...PLACEMENT_AND_OCCLUSION_RULES,
    ...TRACE_AND_CACHE_RULES,
    ...RADIANCE_CACHE_RULES,
    ...IRRADIANCE_FIELD_RULES,
    ...RESERVOIR_GATHER_RULES,
  }))()
/** The screen probes setting `field` of a runtime's context (`contextReader`): its default where the
 *  context holds none. */
export const readScreenProbeSetting = /* @__PURE__ */ contextReader(SCREEN_PROBE_RULES)
/** Whether the short-range occlusion switch is on in a runtime's context, as the probes resolve it: the reference mode (`screenProbeReferenceMode`) turns it off. */
export const readShortRangeOcclusion = (context: Parameters<typeof readScreenProbeSetting>[0]) =>
  readScreenProbeSetting(context, 'screenProbeShortRangeOcclusion') &&
  !readScreenProbeSetting(context, 'screenProbeReferenceMode')
/** The field of one setting of the screen probes. */
export type ScreenProbeField = keyof typeof SCREEN_PROBE_RULES
/** The screen probes' settings as a host writes them, by their fields: each its value, or nothing for its
 *  default. */
export type ScreenProbeOptions = SettingOptions<typeof SCREEN_PROBE_RULES>

/** The values of every setting, resolved (`resolveSettings`). */
export type ScreenProbeValues = SettingValues<typeof SCREEN_PROBE_RULES>

/** What a view's screen probes are: the values of the settings (`values`, read by their own names) and what the level and the
 *  settings make together (`resolveScreenProbes`) — the level's row, scaled where a setting scales it. */
export type ScreenProbeSettings = LevelKnobs & {
  values: ScreenProbeValues
  /** The level the settings were resolved at. */
  level: ScreenProbeLevel
  /** Whether the view draws the level at all: false at the level `'off'`. */
  enabled: boolean
  /** Rays along a side of a probe's octahedron the filter and the integration work at (`screenProbeGatherScale` of the tracing resolution). */
  gatherResolution: number
  /** The passes of the spatial filter: none where it is off or its kernel is. */
  spatialFilterPasses: number
  /** The frames a pixel's history holds at most, scaled by the update speed. */
  maxFramesAccumulated: number
  /** Whether the short-range occlusion is searched and applied. */
  occlusion: boolean
  /** The reduction the integration of the probes runs at (`screenProbeIntegrateDownsampleFactor`), 1 or 2: the pixels of the image over a texel of it. */
  integrateDownsample: number
  /** How a pixel's diffuse light is integrated from the probes (`screenProbeDiffuseIntegralMethod`, `DIFFUSE_INTEGRAL_METHOD`): the probes' preintegrated irradiance, the pixel's BRDF
   *  sampled over the probes' radiance, the numerical integral over every texel of the probes (the slow reference); the first at the level off. */
  integralMethod: number
  /** Whether the integration is dispatched over the lists of tiles of its three modes (`screenProbeIntegrationTileClassification`), with an integral
   *  method that is not the numerical one: else it is dispatched over every pixel at once. */
  tileClassification: boolean
  /** Whether the occlusion keeps its bent normal: the switch over a level that allows it, with the occlusion searched. */
  bentNormal: boolean
  /** The rays a pixel casts for its short-range occlusion where the horizon search is off (`screenProbeOcclusionHorizonSearch`), none else. */
  occlusionRays: number
  /** Whether the short-range occlusion is cast through the scene's triangles in place of the horizon search or the screen's rays (`screenProbeShortRangeAOHardwareRayTracing`, with the occlusion searched),
   *  the rays a pixel casts then (four, eight from a quality of 2, sixteen from 6) and how far off its surface along its normal, in metres, each starts. */
  occlusionTriangles: boolean
  occlusionTriangleRays: number
  occlusionTriangleBias: number
  /** The way the indirect light is gathered, and, for the irradiance field, its shape (`irradianceField*`): the cache of probes round the pixels, the maps of each probe, and how the pixels read them. */
  finalGather: FinalGatherMethod
  irradianceField: IrradianceFieldSettings
  /** Whether the short-range occlusion also gathers the light the near surfaces of the last image give a pixel (`screenProbeShortRangeGI`), which only the horizon search finds. */
  shortRangeGi: boolean
  /** Whether the pixels of a thin double-sided sheet gather the light along their backface: the switch over a level that allows it. */
  backfaceDiffuse: boolean
  /** Whether the far light comes from the radiance cache: the switch. */
  radianceCache: boolean
  /** What the radiance cache — a map of the light by direction in every probe of the world's pool — is made of: the settings
   *  the world's probes trace it by. */
  cache: RadianceCacheSettings
  /** The inverse of the share of a pixel's light that must move for its history to give way. */
  fastUpdateInverseFraction: number
  /** Whether the rays' directions follow the light (the importance sampling's second half). */
  importanceLighting: boolean
  /** The linear steps along the ray past a hit that look for a thin feature (0 while foliage hits are skipped). */
  thicknessCertaintySteps: number
  /** Whether a probe's composited radiance is blended with the last image's (`screenProbeTemporalFilterProbes`). */
  temporalFilterProbes: boolean
  /** Whether the probes keep an ambient occlusion of their own beside their radiance (`screenProbeExtraAmbientOcclusion`). */
  extraAo: boolean
  /** The levels of detail of the probes' filtered radiance (`screenProbeGatherNumMips`): each level halves the side, border included, which is the
   *  gather's plus two to the power of the levels. */
  gatherMips: number
}

/** Whether the short-range occlusion is searched and applied: its switch is on and its strength is above zero. */
const searchesOcclusion = (switchedOn: boolean, intensity: number) => switchedOn && intensity > 0

/** How the translucent surfaces mark the cells of the radiance cache they read (`translucentMarkOf`): their meshes drawn at the view's size
 *  divided by `downsample`, a fragment hidden by the farthest depth of the opaque surfaces' pyramid (read at its level `hizMip`) marking nothing
 *  where `hizTest`, the others marking their point with a level's share of the answer fading over `1 / invFade` probes at its edge. */
export interface TranslucentMarkSettings {
  downsample: number
  hizMip: number
  hizTest: boolean
  invFade: number
}

/** The radiance cache's settings, resolved (`resolveScreenProbes`; the translucency volume's cache has its own, `translucencyCacheSettings`). */
interface RadianceCacheSettings {
  /** Texels along a side of a probe's map. */
  resolution: number
  /** Probes traced an image, in the cost of a whole map each, the update speed taken in (`screenProbeUpdateSpeed`, held to
   *  `BUDGET_SPEED_RANGE`). */
  budget: number
  /** The factor the probes' atlas is divided by for the temporary atlas the probes one image updates are traced into: it names the probes
   *  an image may queue (`probeQueueFor`). */
  temporaryAtlasDownsample: number
  /** How a probe's map is cut into the tiles that are traced (`RADIANCE_TRACE_TILES`). */
  tiles: (typeof RADIANCE_TRACE_TILES)[number]
  /** The frames a world probe nothing reads is kept before it is given back. */
  framesToKeepProbes: number
  /** Where the last image cast no screen probe, the cells it reads are marked from the image downsampled by `interpolateDownsample`
   *  (the factor the pixels would be interpolated at) and then by `markDownsample`. */
  markDownsample: number
  interpolateDownsample: number
  /** The translucent surfaces' own mark of the cells they read, none where `screenProbeTranslucencyReflectionsRadianceCache` is off. */
  translucentMark: TranslucentMarkSettings | undefined
  /** Whether the trace tiles are ordered by the direction they trace before they are traced (`screenProbeRadianceCacheSortTraceTiles`). */
  sortTiles: boolean
  /** The value of the screen probes' lobes above which a tile of a probe's map is traced at twice the resolution (`screenProbeRadianceCacheSupersampleTileBrdfThreshold`). */
  tileThreshold: number
  /** Whether a probe's map is averaged with its neighbours', and the angle that weighs them, in radians. */
  filter: boolean
  filterAngle: number
  /** The squares of the distances, in metres, past which a probe is traced at half its side, and within which it may be traced at
   *  twice it. */
  downsampleSq: number
  supersampleSq: number
  /** The levels of detail of the final maps (a cone wider than a texel reads a coarser one), and whether the sky is kept apart from
   *  the light, as the share of a ray that left the scene, to be read from the sky itself. */
  mipmaps: number
  skyVisibility: boolean
  /** The format the maps' light is stored at (`lightingDataFormat`, the one setting every family that keeps light shares). */
  light: LightingDataFormat
  /** The scale of the nearest a probe's ray starts at, over its cell's diagonal. */
  minTraceScale: number
  /** Whether the cache makes irradiance maps beside its radiance (the irradiance field's: `CalculateIrradiance`), which adds the sky light's leaking to the rays cast through the scene's triangles
   *  (`SkylightLeaking`, `RadianceCacheHardwareRayTracing.cpp:543`). */
  calculatesIrradiance: boolean
  /** The roughness the leaking sky light is read at (`screenProbeSkylightLeakingRoughness`), the inverse of the distance it leaks whole at, per metre, and its share by channel, the view's (the image
   *  writes it before the cache reads it: zero until then). */
  skylightLeakingRoughness: number
  skylightLeakingInverseDistance: number
  skylightLeak: [number, number, number]
}

/** The scales of the update speed the radiance cache's budget takes in: the speed is held between them. */
const BUDGET_SPEED_RANGE = [0.5, 4] as const

/** The translucent surfaces' mark, from the settings: the pyramid level its depth test reads is one under the log2 of the downsample (none under the
 *  first), the fade over `invFade`, the inverse of the fade size in probes (the translucency volume's marks alone, which no fragment fades, take one). */
export function translucentMarkSettings(
  values: ScreenProbeValues,
  invFade: number,
): TranslucentMarkSettings {
  const downsample = values.screenProbeTranslucencyReflectionsMarkDownsampleFactor
  return {
    downsample,
    // The pyramid's level 0 is the full image (the reference's first level is half of it): one level further than the reference names.
    hizMip: Math.max(Math.floor(Math.log2(downsample)), 1),
    hizTest: values.screenProbeTranslucencyReflectionsHizOcclusionTest,
    invFade,
  }
}

/** The translucent surfaces' mark of the radiance cache, none where they do not mark it. */
const translucentMarkOf = (values: ScreenProbeValues) =>
  values.screenProbeTranslucencyReflectionsRadianceCache
    ? translucentMarkSettings(values, 1 / values.screenProbeTranslucencyReflectionsClipmapFadeSize)
    : undefined

/** The radiance cache's settings of a view's screen probes, from the settings and the level's row. */
function resolveRadianceCache(
  values: ScreenProbeValues,
  rows: LevelKnobs,
  light: LightingDataFormat,
): RadianceCacheSettings {
  return {
    resolution: rows.radianceProbeResolution,
    budget: Math.round(
      rows.radianceProbeBudget * clamp(values.screenProbeUpdateSpeed, ...BUDGET_SPEED_RANGE),
    ),
    tiles: values.screenProbeRadianceCacheTraceTiles,
    framesToKeepProbes: values.screenProbeRadianceCacheFramesToKeepProbes,
    temporaryAtlasDownsample: values.screenProbeRadianceCacheTemporaryAtlasDownsampleFactor,
    markDownsample: values.screenProbeMarkDownsampleFactor,
    interpolateDownsample: values.screenProbeInterpolateDownsampleFactor,
    translucentMark: translucentMarkOf(values),
    sortTiles: values.screenProbeRadianceCacheSortTraceTiles,
    tileThreshold: values.screenProbeRadianceCacheSupersampleTileBrdfThreshold,
    filter: values.screenProbeRadianceCacheSpatialFilter,
    filterAngle: values.screenProbeRadianceCacheFilterHitAngle,
    downsampleSq: values.screenProbeRadianceCacheDownsampleDistance ** 2,
    supersampleSq: Math.max(values.screenProbeRadianceCacheSupersampleDistance, 0) ** 2,
    mipmaps: values.screenProbeRadianceCacheMipmaps,
    skyVisibility: values.screenProbeRadianceCacheSkyVisibility,
    light,
    minTraceScale: SCREEN_PROBE_CONSTANTS.radianceProbeMinTraceScale,
    calculatesIrradiance: false,
    skylightLeakingRoughness: values.screenProbeSkylightLeakingRoughness,
    skylightLeakingInverseDistance:
      1 /
      Math.min(values.screenProbeFullSkylightLeakingDistance, values.screenProbeMaxTraceDistance),
    skylightLeak: [0, 0, 0],
  }
}

/** A setting that names the level's row by a negative value: its value where it is one, else the row's. */
const namedOr = (asked: number, row: number) => (asked < 0 ? row : asked)

/** The reduction the short-range occlusion is searched at, as asked: the setting's, from 1 to 2, else the level's row (the level's value of the setting). */
const requestedOcclusionDownsample = (values: ScreenProbeValues, level: number) => {
  const asked = values.screenProbeShortRangeAODownsampleFactor
  return asked < 0 ? level : clamp(asked, 1, 2)
}

/** The reduction the integration is asked to run at (`screenProbeIntegrateDownsampleFactor`), from 1 to 2; 1 where its tiles are not classified
 *  (`screenProbeIntegrationTileClassification`). */
const requestedIntegrateDownsample = (values: ScreenProbeValues) =>
  values.screenProbeIntegrationTileClassification
    ? clamp(values.screenProbeIntegrateDownsampleFactor, 1, 2)
    : 1

/** The reduction the short-range occlusion is searched at: the one asked, else 1 where the occlusion is applied during the integration and
 *  the integration is not asked to run at that same reduction (the integration then reads the occlusion texel of its own pixel), or where it
 *  has no temporal pass to filter the fewer texels. */
function occlusionDownsampleOf(values: ScreenProbeValues, level: number) {
  const requested = requestedOcclusionDownsample(values, level)
  if (values.screenProbeShortRangeAOApplyDuringIntegration)
    return requested === requestedIntegrateDownsample(values) ? requested : 1
  return values.screenProbeOcclusionTemporal ? requested : 1
}

/** The reduction the integration of the probes runs at: a pixel in this many along each side of the image, the others rebuilt by the temporal
 *  pass from the four texels round them. The one asked, else 1 where the level is off, or where the occlusion is searched and applied during
 *  the integration at another reduction. */
function integrateDownsampleOf(
  values: ScreenProbeValues,
  level: number,
  casts: boolean,
  occlusion: boolean,
) {
  const requested = requestedIntegrateDownsample(values)
  if (
    !casts ||
    (occlusion &&
      values.screenProbeShortRangeAOApplyDuringIntegration &&
      requestedOcclusionDownsample(values, level) !== requested)
  )
    return 1
  return requested
}

/** The level's row, but for the values the settings name (a negative one names the row's). */
function namedKnobs(values: ScreenProbeValues, row: LevelKnobs): LevelKnobs {
  return {
    ...row,
    downsampleFactor: namedOr(values.screenProbeDownsampleFactor, row.downsampleFactor),
    tracingResolution: namedOr(values.screenProbeTracingResolution, row.tracingResolution),
    adaptiveProbes: namedOr(values.screenProbeNumAdaptiveProbes, row.adaptiveProbes),
    jitterWidth: namedOr(values.screenProbeFullResolutionJitterWidth, row.jitterWidth),
    occlusionSlices:
      values.screenProbeOcclusionSlices < 1
        ? row.occlusionSlices
        : values.screenProbeOcclusionSlices,
    occlusionForegroundPower:
      values.screenProbeOcclusionForegroundPower < 0
        ? row.occlusionForegroundPower
        : clamp(values.screenProbeOcclusionForegroundPower, ...FOREGROUND_POWER_RANGE),
    occlusionPyramid: namedOr(values.screenProbeOcclusionPyramid, +row.occlusionPyramid) > 0,
  }
}

/** A scale from one up multiplies the tracing's resolution by the whole number nearest it (held to `MAX_GATHER_SIDE`), under one it divides it by the one nearest its inverse. */
const gatherResolutionOf = (scale: number, tracingResolution: number) =>
  scale >= 1
    ? Math.min(tracingResolution * Math.round(scale), MAX_GATHER_SIDE)
    : Math.max(1, Math.trunc(tracingResolution / Math.round(1 / Math.max(scale, 0.1))))

/** The irradiance field's numbers from the settings. */
function irradianceFieldOf(values: ScreenProbeValues): IrradianceFieldSettings {
  return {
    /** The levels of probes of the irradiance field, from 1 (4 by default); each is wider than the
     *  one before by irradianceFieldClipmapDistributionBase. Takes a whole number from 1 to 6.
     *  @defaultValue 4 */
    clipmaps: values.irradianceFieldNumClipmaps,
    /** The extent of the first level of the irradiance field, in metres (50 by default). Takes a
     *  number from 0.01 to 1000000. @defaultValue 50 */
    worldExtent: values.irradianceFieldClipmapWorldExtent,
    /** The base of the power that sizes each next level of the irradiance field against the first
     *  (2 by default). Takes a number from 1 to 16. @defaultValue 2 */
    distributionBase: values.irradianceFieldClipmapDistributionBase,
    /** The probes of the irradiance field traced each image, in the cost of a whole map each (100
     *  by default). Takes a whole number of at least 0. @defaultValue 100 */
    budget: values.irradianceFieldNumProbesToTraceBudget,
    /** The cells a side of a level of the irradiance field's probe placement grid, from 1 to 256
     *  (64 by default). Takes a whole number from 1 to 256. @defaultValue 64 */
    gridResolution: values.irradianceFieldGridResolution,
    /** The texels a side of a probe's radiance map in the irradiance field, 8 to 64 (16 by
     *  default): the rays traced for a probe are its square. Takes a whole number from 8 to 64.
     *  @defaultValue 16 */
    probeResolution: values.irradianceFieldProbeResolution,
    /** The texels a side of a probe's irradiance map in the irradiance field (6 by default). Takes
     *  a whole number from 1 to 32. @defaultValue 6 */
    irradianceResolution: values.irradianceFieldIrradianceProbeResolution,
    /** The texels a side of a probe's occlusion map in the irradiance field (16 by default). Takes
     *  a whole number from 1 to 64. @defaultValue 16 */
    occlusionResolution: values.irradianceFieldOcclusionProbeResolution,
    /** The levels of detail of the radiance maps of the irradiance field, 1 to 3 (3 by default).
     *  Takes a whole number from 1 to 3. @defaultValue 3 */
    mipmaps: values.irradianceFieldNumMipmaps,
    /** The probes along a side of the irradiance field's atlas, 1 to 255 (128 by default): the
     *  memory the field holds; past it the cells go unanswered. Takes a whole number from 1 to 255.
     *  @defaultValue 128 */
    atlasProbes: values.irradianceFieldProbeAtlasResolutionInProbes,
    /** The bias off the surface, along its normal and toward the viewer, the occlusion of a probe
     *  is read at to avoid self-occlusion, as a share of three quarters of a cell (0.8 by default).
     *  Takes a number from 0 to 100. @defaultValue 0.8 */
    occlusionBias: values.irradianceFieldProbeOcclusionBias,
    /** The radius of the short-range occlusion the irradiance field gathers with, in pixels (32 by
     *  default). Takes a number from 0 to 4096. @defaultValue 32 */
    shortRangeRadius: values.irradianceFieldShortRangeAORadius,
    /** The reduction the irradiance field is interpolated and shaded at, 1 or 2 (2 by default).
     *  Takes a whole number from 1 to 2. @defaultValue 2 */
    interpolateDownsample: values.irradianceFieldInterpolateDownsampleFactor,
    /** The reduction, on top of the interpolation's, the pixels mark the irradiance field's probes
     *  at, 1 to 8 (2 by default): too high and small geometry flickers black. Takes a whole number
     *  from 1 to 8. @defaultValue 2 */
    markDownsample: values.irradianceFieldMarkProbesDownsampleFactor,
    /** Whether the irradiance field places probes where an interpolation fails for want of an
     *  unoccluded one (false by default). @defaultValue false */
    adaptivePlacement: values.irradianceFieldAdaptivePlacement,
    /** One pixel in every tile of this many pixels a side reports the interpolation failures of the
     *  adaptive placement, 1 to 256 (8 by default). Takes a whole number from 1 to 256.
     *  @defaultValue 8 */
    feedbackTile: values.irradianceFieldAdaptivePlacementFeedbackTileSize,
    /** How the irradiance field's probes are moved off the surfaces they stand too near before they
     *  are traced: gbuffer (the default), toward the ideal place the image's pixels near the probe
     *  show (a fifth along their normal, four fifths toward the eye, a quarter of a cell off the
     *  surface), averaged, within a quarter of a cell of the cell's centre; globalDistanceField, to
     *  the best of 64 places within a quarter of a cell round a probe that stands within a
     *  twentieth of a cell of a surface of the global distance field; none, probes stay on their
     *  cell's centre. Takes one of 'none', 'gbuffer', 'globalDistanceField'. @defaultValue
     *  'gbuffer' */
    probeOffsetMode: values.radianceCacheIrradianceProbeOffsetMode,
    /** The roughness past which a pixel of the irradiance field takes its diffuse light as its
     *  rough specular (0.8 by default). @defaultValue 0.8 */
    maxRoughnessToEvaluateRoughSpecular: values.irradianceFieldMaxRoughnessToEvaluateRoughSpecular,
  }
}

/** The rays the occlusion casts without the horizon search: four, eight from a quality of 2, sixteen from 6. */
const pixelRaysOf = (values: ScreenProbeValues) =>
  values.screenProbeQuality >= 6 ? 16 : values.screenProbeQuality >= 2 ? 8 : 4
const occlusionRaysOf = (values: ScreenProbeValues) =>
  values.screenProbeOcclusionHorizonSearch ? 0 : pixelRaysOf(values)

/** The settings' switches and numbers that are read off the values alone (the level's row, whether the level casts and the occlusion is searched). */
function switchesOf(
  values: ScreenProbeValues,
  knobs: LevelKnobs,
  casts: boolean,
  occlusion: boolean,
) {
  return {
    integralMethod: casts
      ? values.screenProbeDiffuseIntegralMethod
      : DIFFUSE_INTEGRAL_METHOD.preintegrated,
    tileClassification:
      casts &&
      values.screenProbeIntegrationTileClassification &&
      values.screenProbeDiffuseIntegralMethod !== DIFFUSE_INTEGRAL_METHOD.numerical,
    shortRangeGi:
      values.screenProbeShortRangeGI &&
      values.screenProbeOcclusionHorizonSearch &&
      !values.screenProbeOcclusionVisibilityBitmask &&
      occlusion,
    occlusionRays: occlusionRaysOf(values),
    occlusionTriangles: values.screenProbeShortRangeAOHardwareRayTracing && occlusion,
    occlusionTriangleRays: pixelRaysOf(values),
    occlusionTriangleBias: values.screenProbeShortRangeAOHardwareRayTracingNormalBias,
    occlusionFoliageStrength: namedOr(
      values.screenProbeOcclusionFoliageStrength,
      knobs.occlusionFoliageStrength,
    ),
    backfaceDiffuse: values.screenProbeTwoSidedFoliageBackfaceDiffuse && knobs.backfaceDiffuse,
    fastUpdateInverseFraction: 1 / Math.max(values.screenProbeFastUpdateFraction, 0.001),
    importanceLighting:
      values.screenProbeImportanceSampling && values.screenProbeImportanceIncomingLighting,
    thicknessCertaintySteps: values.screenProbeSkipFoliageHits
      ? 0
      : values.screenProbeThicknessCertaintySteps,
    temporalFilterProbes: casts && values.screenProbeTemporalFilterProbes,
    extraAo: casts && values.screenProbeExtraAmbientOcclusion,
    gatherMips: casts ? values.screenProbeGatherNumMips : 1,
  }
}

/**
 * The numbers a view's screen probes run on, from its settings: the level's values, the quality's scales
 * (rays along a side the power of two over the truncated `√quality · tracingResolution`, four to sixteen; the tile
 * halved from a quality of six), the update speed's (the history's frames over `√clamp(speed, ½, 8)`), the gather
 * resolution (the tracing one over the whole number nearest the inverse of the gather scale), and the individual
 * switches. A tile is never under four pixels nor over sixty-four.
 */
export function resolveScreenProbes(
  asked: ScreenProbeValues,
  light: LightingDataFormat = 'r11g11b10',
): ScreenProbeSettings {
  const reference = asked.screenProbeReferenceMode
  const values = reference ? { ...asked, ...REFERENCE_MODE_VALUES } : asked
  const level = values.screenProbes
  const casts = castsProbes(level)
  // The level `'off'` runs no probe: its row is the default level's, which nothing reads.
  const row: LevelKnobs = SCREEN_PROBE_LEVEL_KNOBS[casts ? level : DEFAULT_SCREEN_PROBE_LEVEL]
  const knobs = namedKnobs(values, row)
  const quality = values.screenProbeQuality
  const rows = SCREEN_PROBE_LEVEL_KNOBS[casts ? level : 'high']
  const tracingResolution = clamp(
    nextPow2(Math.trunc(Math.sqrt(quality) * knobs.tracingResolution)),
    ...TRACING_RANGE,
  )
  const speed = 1 / Math.sqrt(clamp(values.screenProbeUpdateSpeed, 0.5, 8))
  const gatherResolution = gatherResolutionOf(values.screenProbeGatherScale, tracingResolution)
  const occlusion = searchesOcclusion(
    values.screenProbeShortRangeOcclusion,
    values.screenProbeOcclusionIntensity,
  )
  const format =
    values.screenProbeIrradianceFormat === 'level'
      ? knobs.irradianceFormat
      : values.screenProbeIrradianceFormat
  const bentNormal = values.screenProbeBentNormal && knobs.bentNormal && occlusion
  return {
    ...knobs,
    values,
    level,
    enabled: casts,
    downsampleFactor: reference
      ? REFERENCE_MODE_SIDES.downsample
      : clamp(knobs.downsampleFactor / (quality >= 6 ? 2 : 1), ...DOWNSAMPLE_RANGE),
    jitterWidth: knobs.jitterWidth * (quality >= 4 ? 0.5 : 1),
    tracingResolution: reference ? REFERENCE_MODE_SIDES.tracing : tracingResolution,
    gatherResolution: reference ? REFERENCE_MODE_SIDES.gather : gatherResolution,
    spatialFilterPasses:
      values.screenProbeSpatialFilter && values.screenProbeSpatialFilterKernel > 0
        ? values.screenProbeSpatialFilterPasses
        : 0,
    maxFramesAccumulated: Math.max(1, Math.round(values.screenProbeMaxFramesAccumulated * speed)),
    radianceCache: values.screenProbeRadianceCache && casts,
    cache: resolveRadianceCache(values, rows, light),
    occlusion,
    occlusionDownsample: occlusionDownsampleOf(values, knobs.occlusionDownsample),
    integrateDownsample: integrateDownsampleOf(values, knobs.occlusionDownsample, casts, occlusion),
    ...switchesOf(values, knobs, casts, occlusion),
    bentNormal,
    finalGather: values.finalGatherMethod,
    irradianceField: irradianceFieldOf(values),
    // Only the spherical harmonics turn the normal toward the bent one, so an occlusion applied during the integration with it takes them.
    irradianceFormat:
      bentNormal && values.screenProbeShortRangeAOApplyDuringIntegration ? 'sh3' : format,
  }
}
