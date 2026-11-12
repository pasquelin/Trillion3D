import {
  ANY_NUMBER,
  atLeast,
  atOpen,
  choiceSetting as choice,
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  resolveSettings,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from '../../contracts/settingRules.ts'
import { IMAGE_EFFECTS_RULES, INDIRECT_LIGHT_RULES } from './qualityLight.ts'
import { INT32, INT32_FROM_ZERO, TABLE_SIDE } from './qualityRanges.ts'

/**
 * The quality settings of the sky module: the switches of the renderer for the atmosphere, the
 * clouds, the light shafts and the sky light, one run-time family (`../../contracts/settingRules.ts`
 * says what that is). They sit in the quality groups the reference writes them in: the atmosphere
 * and the clouds in the effects group, the light shafts in the image effects group (the
 * post-processing one) and the sky light in the indirect light group (the global illumination one)
 * (`SKY_QUALITY_RULES_BY_GROUP`). The presets write the settings the reference's
 * quality levels write: `smooth`, `balanced`, `fine` the levels 0, 1 and 2 (`SKY_PRESET_LEVELS`),
 * `max` nothing — the level 3, which the reference draws at when none is chosen, is each setting's
 * default here —, and `cinematic` the level above it (`SKY_PRESET_LEVELS`).
 */

/** The ways the clouds are traced at a reduced size and brought back to the view's, in the order
 *  the shader is told them: traced at a quarter of the size and rebuilt at half, then enlarged;
 *  traced at half, then enlarged; traced at a quarter and rebuilt at the full size (a cloud cannot
 *  hide behind an opaque mesh in this one); traced at the full size, with nothing rebuilt. */
export const CLOUD_TRACE_SIZES = ['quarterToHalf', 'half', 'quarterToFull', 'full'] as const

/** The ways the traced clouds are laid over the scene, in the order the shader is told them:
 *  bilinear; bilinear with a jitter; the nearest with a depth test; bilinear with a jitter keeping
 *  the closest; bilateral. The two reduced-size traces that rebuild at the full size or trace at
 *  the full size read the nearest with a depth test whatever is asked. */
export const CLOUD_UPSAMPLINGS = [
  'bilinear',
  'bilinearJitter',
  'nearestDepth',
  'bilinearJitterClosest',
  'bilateral',
] as const

/** The views of the clouds' tracing that replace the clouds in the image, in the order the shader is
 *  told them: none; the share of each ray's samples where the material's conservative density is
 *  above zero (the red channel); the same for the material's empty-space output, with where the
 *  empty-space table starts the rays (the green channel). */
export const CLOUD_DEBUG_VIEWS = ['none', 'conservativeDensity', 'emptySpaceSkipping'] as const

/** The centimetres in a kilometre. */
export const CM_PER_KM = 100000

/** The air: its switches, samples and tables. */
const AIR_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the atmosphere is drawn at all. @defaultValue true */
    atmosphereOn: flag('atmosphereOn', true),
    /** Whether the clouds are drawn at all. @defaultValue true */
    cloudsOn: flag('cloudsOn', true),
    /** Whether the sky is read from a table of the view directions instead of marched per pixel
     *  (its samples between atmosphereSamplesMin and atmosphereSamplesMax, jittered by blue noise):
     *  faster, with artefacts where the sky has fine detail such as the earth shadow or a
     *  scattering lobe. @defaultValue true */
    skyTableFast: flag('skyTableFast', true),
    /** Whether the haze on opaque surfaces is read from the low-resolution volume made for
     *  translucent ones: faster, with the same artefacts. @defaultValue true */
    aerialFastOnOpaque: flag('aerialFastOnOpaque', true),
    /** Fewest samples of the atmosphere march, from 1; the count grows with the distance up to
     *  atmosphereSamplesMax. Takes a number of at least 1. @defaultValue 4 */
    atmosphereSamplesMin: number('atmosphereSamplesMin', 4, atLeast(1)),
    /** Most samples of the atmosphere march, from 1; read no lower than atmosphereSamplesMin. Takes
     *  a number of at least 1. @defaultValue 128 */
    atmosphereSamplesMax: number('atmosphereSamplesMax', 128, atLeast(1)),
    /** Distance in kilometres at which the atmosphere march takes its most samples, from 0.0001.
     *  Takes a number of at least 0.0001. @defaultValue 150 */
    atmosphereDistanceToMaxSamplesKm: number(
      'atmosphereDistanceToMaxSamplesKm',
      150,
      atLeast(1e-4),
    ),
    /** Whether the sky table's and the haze volume's marches read the shadow map of a light that
     *  asks for it (shadowsAir), for the shadows the air shows. @defaultValue true */
    atmosphereSampleLightShadowMap: flag('atmosphereSampleLightShadowMap', true),
    /** Fewest samples of the march that fills the sky table, from 1. Takes a number of at least 1.
     *  @defaultValue 4 */
    skyTableSamplesMin: number('skyTableSamplesMin', 4, atLeast(1)),
    /** Most samples of the march that fills the sky table, from 1; read no lower than
     *  skyTableSamplesMin. Takes a number of at least 1. @defaultValue 128 */
    skyTableSamplesMax: number('skyTableSamplesMax', 128, atLeast(1)),
    /** Distance in kilometres at which the march that fills the sky table takes its most samples,
     *  from 0.0001. Takes a number of at least 0.0001. @defaultValue 150 */
    skyTableDistanceToMaxSamplesKm: number('skyTableDistanceToMaxSamplesKm', 150, atLeast(1e-4)),
    /** Most samples a slice of the haze volume takes, from 1. Takes a number of at least 1.
     *  @defaultValue 4 */
    aerialSamplesPerSlice: number('aerialSamplesPerSlice', 4, atLeast(1)),
    /** Slices of the haze volume along the depth, a whole number from 4. Takes a whole number from
     *  4 to 2147483647. @defaultValue 16 */
    aerialDepthSlices: integer('aerialDepthSlices', 16, TABLE_SIDE),
    /** Length in kilometres of the haze volume, from 1; the last slice is used beyond it. Takes a
     *  number of at least 1. @defaultValue 96 */
    aerialDepthKm: number('aerialDepthKm', 96, atLeast(1)),
    /** Side in texels of the haze volume, a whole number from 4. Takes a whole number from 4 to
     *  2147483647. @defaultValue 32 */
    aerialWidth: integer('aerialWidth', 32, TABLE_SIDE),
    /** Whether a surface at or before where the haze starts skips the read of the haze volume,
     *  which saves time. @defaultValue true */
    aerialDepthTest: flag('aerialDepthTest', true),
    /** Samples that build the transmittance table, from 1. Takes a number of at least 1.
     *  @defaultValue 10 */
    transmittanceSamples: number('transmittanceSamples', 10, atLeast(1)),
    /** Samples that build the multiple-scattering table, from 1. Takes a number of at least 1.
     *  @defaultValue 15 */
    multiScatterSamples: number('multiScatterSamples', 15, atLeast(1)),
    /** Whether the transmittance table is kept in four 8-bit channels, at lower quality.
     *  @defaultValue false */
    transmittanceSmallFormat: flag('transmittanceSmallFormat', false),
    /** Whether the transmittance table is built; off, the air answers as clear toward a light.
     *  @defaultValue true */
    transmittanceTable: flag('transmittanceTable', true),
    /** Whether the table of the distant sky light, the fog's sky, is made every image; off, it is
     *  black. @defaultValue true */
    distantSkyLightTable: flag('distantSkyLightTable', true),
    /** Whether the multiple scattering is built from 8 directions over the sphere and not from two:
     *  more exact, dearer. @defaultValue false */
    multiScatterHighQuality: flag('multiScatterHighQuality', false),
    /** Altitude in kilometres at which the sky is sampled to integrate the distant sky light.
     *  @defaultValue 6 */
    distantSkyLightAltitudeKm: number('distantSkyLightAltitudeKm', 6, ANY_NUMBER),
    /** Whether the haze volume's cells are kept in four 32-bit floats and not four half floats; the
     *  volume then holds half as many cells. @defaultValue false */
    skyTablesFullPrecision: flag('skyTablesFullPrecision', false),
    /** Width in texels of the transmittance table, a whole number from 4. Takes a whole number from
     *  4 to 2147483647. @defaultValue 256 */
    transmittanceWidth: integer('transmittanceWidth', 256, TABLE_SIDE),
    /** Height in texels of the transmittance table, a whole number from 4. Takes a whole number
     *  from 4 to 2147483647. @defaultValue 64 */
    transmittanceHeight: integer('transmittanceHeight', 64, TABLE_SIDE),
    /** Width in texels of the multiple-scattering table, a whole number from 4. Takes a whole
     *  number from 4 to 2147483647. @defaultValue 32 */
    multiScatterWidth: integer('multiScatterWidth', 32, TABLE_SIDE),
    /** Height in texels of the multiple-scattering table, a whole number from 4. Takes a whole
     *  number from 4 to 2147483647. @defaultValue 32 */
    multiScatterHeight: integer('multiScatterHeight', 32, TABLE_SIDE),
    /** Width in texels of the sky table, a whole number from 4. Takes a whole number from 4 to
     *  2147483647. @defaultValue 192 */
    skyTableWidth: integer('skyTableWidth', 192, TABLE_SIDE),
    /** Height in texels of the sky table, a whole number from 4. Takes a whole number from 4 to
     *  2147483647. @defaultValue 104 */
    skyTableHeight: integer('skyTableHeight', 104, TABLE_SIDE),
  }))()

/** The clouds: the samples, the light they gather and the lamps. */
const CLOUD_SAMPLING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Most samples a cloud view ray takes; read no lower than 2. @defaultValue 768 */
    cloudViewSamplesMax: number('cloudViewSamplesMax', 768, ANY_NUMBER),
    /** Most samples a cloud ray seen in a reflection takes; read no lower than 2. @defaultValue
     *  80 */
    cloudReflectionSamplesMax: number('cloudReflectionSamplesMax', 80, ANY_NUMBER),
    /** Most samples a cloud shadow ray takes; read no lower than 2. @defaultValue 80 */
    cloudShadowSamplesMax: number('cloudShadowSamplesMax', 80, ANY_NUMBER),
    /** Most samples a cloud shadow ray seen in a reflection takes; read no lower than 2.
     *  @defaultValue 24 */
    cloudReflectionShadowSamplesMax: number('cloudReflectionShadowSamplesMax', 24, ANY_NUMBER),
    /** Fewest samples a cloud ray takes, a whole number from 0; it keeps a layer used as low fog
     *  fine near the eye. Takes a whole number from 0 to 2147483647. @defaultValue 2 */
    cloudSamplesMin: integer('cloudSamplesMin', 2, INT32_FROM_ZERO),
    /** Most samples a cloud ray takes once its count is worked out, a whole number from 0; it keeps
     *  a long ray from holding the GPU, and set too low leaves the clouds incomplete. Takes a whole
     *  number from 0 to 2147483647. @defaultValue 2147483647 */
    cloudSamplesClamp: integer('cloudSamplesClamp', INT32[1], INT32_FROM_ZERO),
    /** Distance in kilometres over which the samples of a cloud ray grow from their minimum to
     *  their maximum, from 0.00001. Takes a number of at least 0.00001. @defaultValue 15 */
    cloudDistanceToMaxSamplesKm: number('cloudDistanceToMaxSamplesKm', 15, atLeast(1 / CM_PER_KM)),
    /** Step of the cloud march, in samples, where the density bound is zero, a whole number from 1:
     *  more is faster but bands. Takes a whole number from 1 to 2147483647. @defaultValue 1 */
    cloudStepOnEmpty: integer('cloudStepOnEmpty', 1, [1, INT32[1]]),
    /** Whether the clouds read the light's shadow map. @defaultValue true */
    cloudSampleLightShadowMap: flag('cloudSampleLightShadowMap', true),
    /** Whether the haze lights the clouds. @defaultValue true */
    cloudAerialPerspective: flag('cloudAerialPerspective', true),
    /** Whether the sun and the moon light the clouds. @defaultValue true */
    cloudAtmosphericLights: flag('cloudAtmosphericLights', true),
    /** Whether the distant sky light lights the clouds. @defaultValue true */
    cloudDistantSkyLight: flag('cloudDistantSkyLight', true),
    /** Whether the haze on the clouds is traced per pixel in a second pass instead of read from its
     *  volume; it needs cloudAerialPerspective. @defaultValue false */
    cloudHighQualityAerial: flag('cloudHighQualityAerial', false),
    /** Whether the fog is applied where the clouds do not cover as well, a little dearer, which
     *  removes a jump where the coverage reaches 0. @defaultValue false */
    cloudFogOnAllPixels: flag('cloudFogOnAllPixels', false),
    /** Whether the lamps light the clouds: experimental and dear. @defaultValue false */
    cloudLocalLights: flag('cloudLocalLights', false),
    /** Samples of the shadow of a lamp on the clouds, read from 0 to 128 (a value beyond is read as
     *  the nearer end); read only with cloudLocalLights. @defaultValue 12 */
    cloudLocalLightShadowSamples: number('cloudLocalLightShadowSamples', 12, ANY_NUMBER),
  }))()

/** The clouds: the shadow map and the sky occlusion. */
const CLOUD_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the clouds shadow map of the sun is built, for a sun that casts cloud shadows.
     *  @defaultValue true */
    cloudShadowMap: flag('cloudShadowMap', true),
    /** The project switch of the clouds' shade on translucent surfaces, decided when the world
     *  opens (a write after it is refused by name, the value left as it was): the shade the clouds
     *  cast on the forward directional light — the one of the highest forwardShadingPriority, then
     *  the brightest — also dims that light on the translucent surfaces, read from the clouds'
     *  shadow map at each vertex and interpolated over the triangle, so it costs a vertex a read
     *  and a pixel nothing. false, the default, the translucent programs hold none of that code and
     *  the clouds shade only opaque surfaces and the fog. @defaultValue false */
    cloudShadowOnTranslucent: atOpen(flag('cloudShadowOnTranslucent', false)),
    /** Largest side of the clouds shadow map, a whole number. Takes a whole number from -2147483648
     *  to 2147483647. @defaultValue 2048 */
    cloudShadowMapResolutionMax: integer('cloudShadowMapResolutionMax', 2048, INT32),
    /** Most samples a ray of the clouds shadow map takes; read no lower than 4. @defaultValue
     *  128 */
    cloudShadowMapSamplesMax: number('cloudShadowMapSamplesMax', 128, ANY_NUMBER),
    /** Factor on the samples of the clouds shadow map when the sun reaches the horizon, from 1; 1
     *  leaves them. Takes a number of at least 1. @defaultValue 2 */
    cloudShadowMapHorizonMultiplier: number('cloudShadowMapHorizonMultiplier', 2, atLeast(1)),
    /** Blur passes smoothing the clouds shadow map, read from 0 (none) to 4: a value beyond is read
     *  as the nearer end. Takes a whole number from -2147483648 to 2147483647. @defaultValue 1 */
    cloudShadowMapSpatialFiltering: integer('cloudShadowMapSpatialFiltering', 1, INT32),
    /** Share of the current image in the clouds shadow map's temporal blend, read from 0 to 1 (a
     *  value beyond is read as the nearer end); 1 turns the blend off. @defaultValue 1 */
    cloudShadowMapNewFrameWeight: number('cloudShadowMapNewFrameWeight', 1, ANY_NUMBER),
    /** Turn of the sun in degrees past which the clouds shadow map's temporal blend starts again.
     *  @defaultValue 10 */
    cloudShadowMapLightRotationCutDegrees: number(
      'cloudShadowMapLightRotationCutDegrees',
      10,
      ANY_NUMBER,
    ),
    /** Length in kilometres the clouds shadow map's position is snapped to so it does not flicker;
     *  0 or less breaks the map's position. @defaultValue 20 */
    cloudShadowMapSnapKm: number('cloudShadowMapSnapKm', 20, ANY_NUMBER),
    /** Whether the clouds shadow map's origin is snapped to its texels, so it does not shimmer when
     *  the camera moves. @defaultValue true */
    cloudShadowMapSnapToPixelGrid: flag('cloudShadowMapSnapToPixelGrid', true),
    /** Whether the clouds shadow map of the first light is drawn over the image: its frustum in
     *  orange, a quad for each texel holding cloud, and the map's sample count in text.
     *  @defaultValue false */
    cloudShadowMapDebug: flag('cloudShadowMapDebug', false),
    /** Above 0, the distance in kilometres of the light from the ground for the clouds shadow map;
     *  0 or less leaves the distance from its extent. @defaultValue 0 */
    cloudShadowMapLightDistanceOverrideKm: number(
      'cloudShadowMapLightDistanceOverrideKm',
      0,
      ANY_NUMBER,
    ),
    /** Whether the clouds' sky occlusion map is built, for a sky light that asks for it: the air's
     *  multiple scattering is dimmed by it under the clouds. @defaultValue true */
    cloudSkyAO: flag('cloudSkyAO', true),
    /** Largest side of the clouds' sky occlusion map, a whole number. Takes a whole number from
     *  -2147483648 to 2147483647. @defaultValue 2048 */
    cloudSkyAOResolutionMax: integer('cloudSkyAOResolutionMax', 2048, INT32),
    /** Samples taken to find the ground occlusion of the clouds sky occlusion, a whole number.
     *  Takes a whole number from -2147483648 to 2147483647. @defaultValue 10 */
    cloudSkyAOTraceSamples: integer('cloudSkyAOTraceSamples', 10, INT32),
    /** Whether the clouds sky occlusion map is dilated and smoothed: integrated over the hemisphere
     *  above each texel. @defaultValue true */
    cloudSkyAOFiltering: flag('cloudSkyAOFiltering', true),
    /** Length in kilometres the clouds sky occlusion map's position is snapped to so it does not
     *  flicker; 0 or less breaks the map's position. @defaultValue 20 */
    cloudSkyAOSnapKm: number('cloudSkyAOSnapKm', 20, ANY_NUMBER),
    /** Whether the clouds sky occlusion map is drawn over the image: its frustum in blue and a quad
     *  for each texel holding cloud. @defaultValue false */
    cloudSkyAODebug: flag('cloudSkyAODebug', false),
  }))()

/** The clouds: the empty-space table, the traced size, the reprojection and the late fog. */
const CLOUD_TARGET_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether a table of where the clouds start, built before the tracing, lets the rays begin
     *  their march there; the built-in material leaves the table input unconnected, which says
     *  clouds are everywhere, so the table holds only the start moved by the slice bias.
     *  @defaultValue false */
    cloudEmptySpaceSkipping: flag('cloudEmptySpaceSkipping', false),
    /** Distance in kilometres the empty-space table covers, read from 1: a lower value is read as
     *  1. @defaultValue 40 */
    cloudEmptySpaceSkippingDepthKm: number('cloudEmptySpaceSkippingDepthKm', 40, ANY_NUMBER),
    /** Slices the start of the empty-space table is moved by; -1 moves it one slice toward the eye.
     *  @defaultValue 0 */
    cloudEmptySpaceSkippingSliceBias: number('cloudEmptySpaceSkippingSliceBias', 0, ANY_NUMBER),
    /** Whether the corners of a cell of the empty-space table are read as well as its centre.
     *  @defaultValue true */
    cloudEmptySpaceSkippingCorners: flag('cloudEmptySpaceSkippingCorners', true),
    /** Replaces the clouds, drawn after the translucent surfaces, by a view of the tracing: 'none';
     *  'conservativeDensity', red the share of each ray's samples that find conservative density
     *  above zero; 'emptySpaceSkipping', red the same share for the material's empty-space output,
     *  green the distance the empty-space table starts the ray at over the table's depth (read with
     *  cloudEmptySpaceSkipping on), the light of the clouds in the other channels. Takes one of
     *  'none', 'conservativeDensity', 'emptySpaceSkipping'. @defaultValue "none" */
    cloudDebugView: choice('cloudDebugView', 'none', CLOUD_DEBUG_VIEWS),
    /** Size the clouds are traced at: 'quarterToHalf' a quarter of the view rebuilt at half, then
     *  enlarged; 'half' half of the view, then enlarged; 'quarterToFull' a quarter rebuilt at the
     *  full size, where a cloud cannot hide behind an opaque mesh; 'full' the full size, with
     *  nothing rebuilt. Takes one of 'quarterToHalf', 'half', 'quarterToFull', 'full'.
     *  @defaultValue "quarterToHalf" */
    cloudTraceSize: choice('cloudTraceSize', 'quarterToHalf', CLOUD_TRACE_SIZES),
    /** Whether the clouds are traced into a target of their own, at the size cloudTraceSize says,
     *  and laid over the scene. @defaultValue true */
    cloudRenderTarget: flag('cloudRenderTarget', true),
    /** The way the traced clouds are laid over the scene: 'bilinear'; 'bilinearJitter';
     *  'nearestDepth', the nearest with a depth test; 'bilinearJitterClosest', with a jitter
     *  keeping the closest; 'bilateral'. Takes one of 'bilinear', 'bilinearJitter', 'nearestDepth',
     *  'bilinearJitterClosest', 'bilateral'. @defaultValue "bilateral" */
    cloudUpsampling: choice('cloudUpsampling', 'bilateral', CLOUD_UPSAMPLINGS),
    /** Size of the clouds' target, read from 0.1 to 1 (a value beyond is read as the nearer end);
     *  read only with a cloudTraceSize of 'quarterToFull'. @defaultValue 1 */
    cloudRenderTargetScale: number('cloudRenderTargetScale', 1, ANY_NUMBER),
    /** Whether the reprojected cloud image is held to the neighbourhood of the new one.
     *  @defaultValue false */
    cloudReprojectionBoxConstraint: flag('cloudReprojectionBoxConstraint', false),
    /** Distance in kilometres a cloud surface must be at for the last image to be reprojected, from
     *  0; 4 hides the errors of reprojecting a layer's single front depth, at the price of a
     *  noisier near cloud. Takes a finite number of at least 0. @defaultValue 0 */
    cloudReprojectionMinDistanceKm: nonNegative('cloudReprojectionMinDistanceKm', 0),
    /** Distance in kilometres past which the pixels uncovered by a moving cloud are no longer
     *  rebuilt, from 0. Takes a finite number of at least 0. @defaultValue 5 */
    cloudDisocclusionMaxDistanceKm: nonNegative('cloudDisocclusionMaxDistanceKm', 5),
    /** Whether the fog is applied to the clouds late in the frame, after they are rebuilt and
     *  enlarged, so it does not lag with them; the enlarging pass costs about twice as much.
     *  @defaultValue true */
    cloudFogLate: flag('cloudFogLate', true),
    /** Whether the translucent surfaces whose material has cloudFog read the cloud image with the
     *  fog already laid on it (cloudFogLate on, a fog in the scene): the rebuild then writes one
     *  more image, which costs a pass over the rebuilt image and its memory. @defaultValue false */
    cloudFogLateOnTranslucent: flag('cloudFogLateOnTranslucent', false),
    /** Kilometres, from the cloud's front, over which the cloud fades in over a translucent surface
     *  whose material has cloudFog (read from 0.0001). @defaultValue 0.5 */
    cloudSoftBlendingDistanceOnTranslucent: number(
      'cloudSoftBlendingDistanceOnTranslucent',
      0.5,
      ANY_NUMBER,
    ),
  }))()

/**
 * The atmosphere's and the clouds' settings by field, each with the default of the reference's
 * level 3. Where that differs from the renderer's own default, it is noted `(…)`. A setting the
 * reference reads without a clamp takes the whole range of its type; one it clamps takes the
 * range of the type and is held to the clamp where it is read (`read from … to …` below), as the
 * reference holds it; a setting the reference does not clamp but whose meaning has bounds takes
 * those bounds as its range, a value beyond them refused.
 * - `atmosphereOn` (on), `cloudsOn` (on): whether the atmosphere and the clouds are drawn at all;
 * - `skyTableFast` (on): the sky is read from a table of the view's directions, not marched per
 *   pixel; faster, but an earth shadow or a scattering lobe in the sky shows artefacts; off, every
 *   pixel of the sky is marched through the air, its samples jittered by the blue noise;
 *   `aerialFastOnOpaque` (on): the haze on opaque surfaces is read from the low-resolution
 *   volume of the haze on translucent ones; the same artefacts; off, a pass over the lit image
 *   marches the haze of each pixel a surface was drawn on, from the eye to its depth, the samples
 *   jittered by the blue noise and the air's lights shaded by the shadow maps and the clouds — the
 *   translucent surfaces read the volume either way;
 * - `atmosphereSamplesMin` (4, 2 at the renderer) and `atmosphereSamplesMax` (128, 32), `skyTableSamplesMin` (4)
 *   and `skyTableSamplesMax` (128, 32): the samples of a march through the air (the marched sky
 *   pixel's, the sky table's), from 1, and from the minimum; the count grows with the distance to
 *   the maximum, itself no more than 32 times the atmosphere's `sampleCountScale`;
 *   `atmosphereDistanceToMaxSamplesKm` and `skyTableDistanceToMaxSamplesKm` (150), from 0.0001:
 *   the distance, in kilometres, at which a march takes its maximum;
 * - `atmosphereSampleLightShadowMap` (on): the sky table's and the haze volume's marches read the
 *   shadow map of a light that asks for it (`SceneLight.shadowsAir`), for the shadows the air shows;
 * - `aerialSamplesPerSlice` (4, 2), from 1: the most samples a slice of the haze volume takes;
 *   `aerialDepthSlices` (16), from 4: the slices along the depth; `aerialDepthKm` (96), from 1: the
 *   volume's length in kilometres, the last slice being used beyond; `aerialWidth` (32), from 4:
 *   its side in texels, the volume's cells held to what the light buffer has room for (32768, or
 *   16384 at `skyTablesFullPrecision`: the slices are cut first); `aerialDepthTest` (on): a surface
 *   at or before where the haze starts skips the read;
 * - `transmittanceSamples` (10) and `multiScatterSamples` (15), from 1: the samples that build
 *   the transmittance table and the multiple-scattering one; `transmittanceSmallFormat` (off): the
 *   transmittance table in four 8-bit channels, at lower quality; `transmittanceTable` (on),
 *   `distantSkyLightTable` (on): whether the transmittance table and the table of the distant sky
 *   light are built (off, the air answers as clear toward a light and the fog's sky is black);
 *   `multiScatterHighQuality` (off): the multiple scattering is built from 8 directions over the
 *   sphere and not from two; `distantSkyLightAltitudeKm` (6): the altitude, in kilometres, the
 *   distant sky light is integrated at, every image; `skyTablesFullPrecision` (off): the haze
 *   volume's cells in four 32-bit floats and not four half floats — the one table the reference's
 *   switch changes, though it names them all;
 * - `transmittanceWidth` (256), `transmittanceHeight` (64), `multiScatterWidth` (32),
 *   `multiScatterHeight` (32), `skyTableWidth` (192), `skyTableHeight` (104), from 4: the sides of
 *   the tables, in texels;
 * - `cloudViewSamplesMax` (768), `cloudReflectionSamplesMax` (80), from 2: the most samples a
 *   view ray and a ray seen in a reflection take; `cloudShadowSamplesMax` (80) and
 *   `cloudReflectionShadowSamplesMax` (24): the same for a shadow ray; a count under 2 is read as 2;
 * - `cloudSamplesMin` (2), a whole number from 0: the fewest samples a ray takes, so that a layer
 *   used as low fog stays fine near the eye; `cloudSamplesClamp` (2147483647), a whole number from
 *   0: the most samples a ray takes once its count is worked out, to keep a long ray from holding
 *   the GPU; `cloudDistanceToMaxSamplesKm` (15), from 0.00001: the distance, in kilometres, over
 *   which the count grows from its minimum to its maximum;
 * - `cloudStepOnEmpty` (1), a whole number from 1: the march's step, in samples, where the density
 *   bound is zero — more is faster but bands;
 * - `cloudSampleLightShadowMap` (on): the clouds read the light's shadow map; `cloudAerialPerspective`
 *   (on), `cloudAtmosphericLights` (on), `cloudDistantSkyLight` (on): the haze, the sun and the
 *   moon, and the distant sky light light the clouds; `cloudHighQualityAerial` (off): the haze on
 *   the clouds is traced per pixel in a second pass, not read from its volume; `cloudFogOnAllPixels`
 *   (off): the fog is applied where the clouds do not cover as well, which removes a jump where the
 *   coverage reaches 0; `cloudLocalLights` (off): the lamps light the clouds, which is dear;
 *   `cloudLocalLightShadowSamples` (12), read from 0 to 128: the samples of the shadow of a lamp;
 * - `cloudShadowOnTranslucent` (off): the clouds' shade of the forward directional light (the one of
 *   the highest `forwardShadingPriority`, then the brightest) also lights the translucent surfaces,
 *   per vertex (`../../../../sdk-browser/src/blend/cloudShade.ts`): read once, when the session
 *   opens, it picks the translucent programs' text, as the project switch it is; off, they hold none
 *   of it;
 * - `cloudShadowMap` (on): the sun's clouds shadow map is built; `cloudShadowMapResolutionMax` (2048):
 *   the largest side of the clouds' shadow map; `cloudShadowMapSamplesMax` (128): the most
 *   samples a ray of that map takes, read no lower than 4; `cloudShadowMapHorizonMultiplier` (2), from 1: the factor on
 *   that count when the sun reaches the horizon; `cloudShadowMapSpatialFiltering` (1), read from 0
 *   to 4: the blur passes smoothing it; `cloudShadowMapNewFrameWeight` (1), read from 0 to 1: the share of the
 *   current image in the map's temporal blend, 1 none; `cloudShadowMapLightRotationCutDegrees` (10):
 *   the turn of the sun, in degrees, past which that blend starts again;
 *   `cloudShadowMapSnapKm` (20): the length, in kilometres, the map's position is snapped to so it
 *   does not flicker; `cloudShadowMapSnapToPixelGrid` (on): the map's origin is snapped to its
 *   texels; `cloudShadowMapLightDistanceOverrideKm` (0): above 0, the distance of the light from
 *   the ground, in kilometres; `cloudShadowMapDebug` (off): the first light's map is drawn over the
 *   image, its frustum in orange and a quad for each texel holding cloud, with the map's sample count
 *   in text;
 * - `cloudSkyAO` (on): the clouds' sky occlusion map is built, for a sky light that asks for it
 *   (`cloudAmbientOcclusion`), and the air's marches dim the first light's multiple scattering by
 *   it; `cloudSkyAOResolutionMax` (2048): the largest side of its map; `cloudSkyAOTraceSamples`
 *   (10): the samples that find the ground's occlusion; `cloudSkyAOFiltering` (on): the map is
 *   dilated and smoothed, integrated over the hemisphere above each texel; `cloudSkyAOSnapKm` (20): the length, in
 *   kilometres, its position is snapped to; `cloudSkyAODebug` (off): the map is drawn over the image,
 *   its frustum in blue and a quad for each texel holding cloud;
 * - `cloudEmptySpaceSkipping` (off): a table of where the clouds start, built each image before the
 *   tracing, lets the rays begin their march there (never in a reflection). The built-in material
 *   leaves the table's input unconnected, and an unconnected input says "matter is there" in every
 *   slice: the table then holds the first slice's start moved by the bias, 0 by default, and the
 *   image is the one without the table, for the cost of the pass;
 *   `cloudEmptySpaceSkippingDepthKm` (40), read from 1: the distance, in kilometres, it covers;
 *   `cloudEmptySpaceSkippingSliceBias` (0): the slices its start is moved by, -1 one slice toward
 *   the eye; `cloudEmptySpaceSkippingCorners` (on): the corners of a cell are read as well as its
 *   centre; `cloudDebugView` (`'none'`, `CLOUD_DEBUG_VIEWS`): the clouds are replaced, after the
 *   translucent surfaces, by the view of the tracing that shows where the samples of each ray find
 *   no conservative density or no matter to skip;
 * - `cloudTraceSize` (`'quarterToHalf'`, `CLOUD_TRACE_SIZES`): the size the clouds are traced at;
 *   `cloudRenderTarget` (on): the clouds are traced into their own target at that size, not into
 *   the scene; `cloudUpsampling` (`'bilateral'`, `CLOUD_UPSAMPLINGS`): the way they are laid over
 *   the scene; `cloudRenderTargetScale` (1), read from 0.1 to 1: the target's size, of
 *   the quarter-to-full trace only; `cloudReprojectionBoxConstraint` (off): the reprojected image
 *   is held to its new neighbourhood; `cloudReprojectionMinDistanceKm` (0), from 0: the distance,
 *   in kilometres, a cloud surface must be at for the last image to be reprojected;
 *   `cloudDisocclusionMaxDistanceKm` (5), from 0: the distance past which the uncovered pixels
 *   are not rebuilt;
 * - `cloudFogLate` (on): the fog is applied to the clouds late in the frame, after they are rebuilt
 *   and enlarged, so it does not lag behind with them; about twice the cost of the enlarging pass.
 * - `cloudFogLateOnTranslucent` (off): with `cloudFogLate`, the translucent surfaces that wear
 *   `cloudFog` read the cloud image with the fog already laid on it, which the rebuild writes as
 *   one more image (about the cost of a pass over the rebuilt image and its memory); off, they read
 *   the image without the fog, as the fog is laid on it only when it is composed over the lit image;
 *   `cloudSoftBlendingDistanceOnTranslucent` (0.5), read from 0.0001: the kilometres, from the
 *   cloud's front, over which the cloud fades in over a translucent surface behind it.
 */
const EFFECTS_RULES = /* @__PURE__ */ (() => ({
  ...AIR_RULES,
  ...CLOUD_SAMPLING_RULES,
  ...CLOUD_SHADOW_RULES,
  ...CLOUD_TARGET_RULES,
}))()

/** The rules by the quality group whose levels write them. */
export const SKY_QUALITY_RULES_BY_GROUP = /* @__PURE__ */ (() =>
  ({
    effects: EFFECTS_RULES,
    imageEffects: IMAGE_EFFECTS_RULES,
    indirectLight: INDIRECT_LIGHT_RULES,
  }) as const)()

/** Every quality setting of the sky, by field. */
export const SKY_QUALITY_RULES = /* @__PURE__ */ (() => ({
  ...EFFECTS_RULES,
  ...IMAGE_EFFECTS_RULES,
  ...INDIRECT_LIGHT_RULES,
}))()
/** The field of one quality setting of the sky. */
export type SkyQualityField = keyof typeof SKY_QUALITY_RULES
/** The sky's quality settings as a host writes them, by their fields: each its value, or nothing
 *  for its default. */
export type SkyQualityOptions = SettingOptions<typeof SKY_QUALITY_RULES>
/** The sky's quality settings, resolved. */
export type SkyQualityValues = SettingValues<typeof SKY_QUALITY_RULES>
/** The sky's quality settings at their defaults: what a word given before the engine holds any live
 *  setting is resolved under (`resolveSky`); the frame follows it under the live ones each image
 *  (`skyAtQuality`). */
export const DEFAULT_SKY_QUALITY: SkyQualityValues = /* @__PURE__ */ resolveSettings(
  SKY_QUALITY_RULES,
  {},
)
