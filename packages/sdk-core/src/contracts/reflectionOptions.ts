import { clamp } from '../../../math/src/scalar/reals.ts'
import { DEG2RAD } from '../../../math/src/constants.ts'
import { CENTIMETRES_PER_METRE } from '../page/format.ts'
import {
  resolveScreenProbes,
  SCREEN_PROBE_RULES,
  type ScreenProbeSettings,
} from '../bounce/screenProbeOptions.ts'
import {
  ANY_NUMBER,
  atLeast,
  atOpen,
  INT32_RANGE,
  choiceSetting as choice,
  countSetting as count,
  flagSetting as flag,
  gatedFlagSetting as gatedFlag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  positiveSetting as positive,
  resolveSettings,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'
import {
  HIT_LIGHTING_RULES,
  hitLightingOf,
  type HitLightingSettings,
} from './hitLightingOptions.ts'
import {
  TRACED_TRANSLUCENCY_RULES,
  type TracedTranslucencyValues,
} from './tracedTranslucencyOptions.ts'
import {
  DEFAULT_REFLECTION_LEVEL,
  REFLECTION_LEVEL_KNOBS,
  REFLECTION_LEVELS,
  type ReflectionKnobs,
  type ReflectionLevel,
} from './reflectionLevels.ts'

/**
 * The reflections: what a reflected ray may spend on its way, stage by stage — the screen first, then
 * the scene, marched through the global distance field, then the screen again for the far distance, then the
 * environment — and how the rays are filtered. Run-time settings, as `./settingRules.ts` says: no
 * compiler job names them, so no manifest carries them; each is read again at each image by the trace
 * (`packages/sdk-browser/src/lighting/reflections/`), and each default is the reference's, but where one is declared a DEVIATION.
 *
 * LEVELS. `reflectionQuality` names one quality level (`REFLECTION_LEVELS`, `./reflectionLevels.ts`): `'off'` traces
 * no ray, every surface reads the probes' field alone; `'medium'` traces the screen alone (no scene march, no far trace, no radiance cache); `'high'`, `'ultra'` (the default) and `'cinematic'` trace
 * and hold the values of their row of `REFLECTION_LEVEL_KNOBS`; `true` is the default level and `false` `'off'`, as
 * the temporal anti-aliasing's level reads them (`resolveSetting`). The other settings are individual, each
 * with its own default. The traced reflections module (`world.modules`, `reflections`) is a switch over
 * `reflectionQuality`: while it is off the settings resolve as `'off'` whatever it says, and the see-through
 * surfaces are drawn by the raster; switched on again, the level written decides.
 *
 * THE SCREEN (`reflectionScreenTraces`, on): a ray first marches the depth pyramid and reads the last lit image where it meets a surface,
 * `reflectionScreenSteps` iterations at most (50), or until no more than
 * `reflectionScreenMinimumOccupancy` lanes of its subgroup are still marching (0: never), a surface being as thick
 * as `reflectionRelativeDepthThickness` (0.5 %) of its depth. The march is strict: a ray that passes behind a
 * surface gives the screen up, one that spends its iterations has hit nothing, and either hands the ray over to the
 * scene where it stopped knowing. A hit near the border of the image, or of the last, is answered by the screen by chance
 * alone, and a hit whose place in the last image's depth is not the depth it is expected at there, within
 * `reflectionHistoryDepthTestRelativeThickness` (0.5 %) of the depth, nor at a pixel beside it (where it is, its light is read there: the
 * antialiasing's jitter moves a small surface's edge by a pixel from one image to the next), was not visible then: the ray goes on to the
 * scene from before it. The hit's place in
 * the last image follows the motion of the surface it lands on. Where a scene trace runs, a hit on a surface the distance fields hold within the cards' reach is left to
 * it (`reflectionScreenFieldlessOnly`, on; DEVIATION, declared: the reference takes every hit. What a reflection shows then follows what the camera
 * sees: an eye that only turned, on long-district's panes, saw the contour of the sky change at each yaw, with notches and hooks, and a pane's
 * reflection is lit image here and card there). What the fields do not hold, a mesh made at run time or one that deforms, stays in the reflections
 * while the screen shows it; the rest does not depend on where the camera looks, at no cost measured (43.4 ms without the screen, 43.2 ms with
 * it, alternated on one page). The field takes a hit only where it draws what the ray's lobe shows: its voxel there (the half voxel of the
 * clipmap that holds a point that far from the eye at most) no wider than the footprint of the ray's cone at the hit. A mirror's hit, which
 * the field's voxels would draw as blocks — long-district's lake showed its towers as fat, offset blocks, its trees as round blobs — stays the
 * screen's: the surface itself, flipped, in place, lit.
 *
 * THE SCENE, marched through the global distance field: a ray the screen did not answer goes on from where
 * the screen stopped knowing it, less four voxels of the clipmap that holds that point, stepping through the
 * field's clipmaps (`../lighting/globalDistanceField.ts`) — its steps dithered by noise near a mirror — up to
 * `reflectionMaxTraceDistance` (2 000 m; DEVIATION, declared: the reference's rays stop at the indirect light's `screenProbeMaxTraceDistance`,
 * 200 m, and a tower off the screen is in no reflection). While the scene trace is on the field takes the sizes of rays marched through
 * it, and the options of its rays (`./globalDistanceFieldOptions.ts`) apply. Where the march meets a surface,
 * the surface's light is read in the surface cache's final lighting at the hit, on the finest page of the cards
 * (`reflectionHiResSurface`, on; off, the coarsest)
 * of the objects near it (`./surfaceCacheOptions.ts`), the page the ray's cone would have read finer being asked
 * of the cache by the feedback (`surfaceCacheFeedback`), or is the lit image where it agrees with the depth
 * (`reflectionSampleSceneColor`, 0; DEVIATION, declared, for the same reason: the reference's is 1); a hit no card gave any light of takes the lit image where it holds the point, else the sky light's diffuse light at its face by `reflectionSkylightLeakingAverageAlbedo`, never black (the reference's is). A march that meets nothing goes
 * on to the screen's far trace where the screen is looked at, then to the environment. The scene trace has one switch, the screen probes'
 * (`screenProbeSceneTraces`, `../bounce/screenProbeOptions.ts`): off, a ray goes from the screen to the sky, in
 * the reflections as in the probes. The lighting of every trace is fogged along the ray
 * (`reflectionHeightFog`) and none brings back more than `reflectionMaxRayIntensity` (40) in the display's white, the radiance times the
 * image's pre-exposure.
 *
 * THE FAR SCREEN TRACE, after the field: a ray that left the outermost clipmap looks once more at what the
 * screen shows, linearly, from where it left the clipmap up to `reflectionDistantScreenDistance` (2 000 m), in
 * `reflectionDistantScreenSteps` (16) steps jittered by noise and `reflectionDistantScreenOffsetBias` (0), a
 * surface within `reflectionDistantScreenDepthThreshold` (2) of the slope of the ray hit, before the
 * environment answers; `reflectionDistantScreenTraces` turns it off. It is a ray's own: a ray that reads the radiance cache
 * past its distance takes the cache's light there instead, and one the screen walked as far as the far trace looks, or to its
 * end, has nothing left there to meet; neither casts it, every other ray does, the cache on or off (DEVIATION, declared: the
 * reference turns it off for every ray while its reflections read the cache, a mirror's included, which never reads it: on
 * long-district's lake a glass tower had no reflection with the cache on, and its sharp one, in place, with it off). A ray the
 * screen walked that far was proved in front of the depth all along it: leaving its far trace out loses no hit within the
 * trace's span.
 *
 * THE RADIANCE CACHE (`reflectionRadianceCache`, true; DEVIATION, declared: the reference's default is off, ours on. Measured on the
 * parity district: 82% of the rays leave the screen trace legitimately (41% leave the screen, 35% pass far behind a nearer surface), and
 * the cache answers the rough ones for about 2 ms less of scene trace, the image the same to the run-to-run noise): the screen probes' radiance cache (`screenProbeRadianceCache`) read for the rough
 * reflections. A pixel rougher than `reflectionRadianceCacheMinRoughness` (0.2, blue noise of `reflectionRadianceCacheRoughnessFadeLength` (0.05)
 * added to its roughness) whose point the cache covers casts a ray shortened from `reflectionRadianceCacheMaxTraceDistance` (5000 cm) at that
 * roughness to `reflectionRadianceCacheMinTraceDistance` (1000 cm) at `reflectionRadianceCacheMaxRoughness` (0.35), never under the nearest the cache
 * asks to be traced; a ray of those that meets nothing in that distance takes the light the cache holds along it instead of going on to the far
 * trace and the environment (`reflectionRadianceCacheStochasticInterpolation`, true: one probe of the eight, drawn by the interpolation weights, as
 * the reference does; false: the eight, weighed), read through a sphere round each probe scaled by `reflectionRadianceCacheReprojectionRadiusScale` (10).
 *
 * THE SCENE THROUGH ITS TRIANGLES (`reflectionHardwareRayTracing`, off; DEVIATION, declared: the reference's is on. Walked by a compute program — no
 * WebGPU device traces rays in hardware —, they cost long-district's lake 15 ms of an image of 49, Emerald's square 4.8 ms, Bistro's street 3.7 ms,
 * for no difference seen at any of those views. On, they cost their walk and the reading of the scene's acceleration structures, and a thin thing a
 * mirror shows near it, which the field melts, keeps its shape; open, on: their dithered hand-over to the field's answer, 50 to 150 m off, draws a
 * band on a lake; the hit lighting, which lights the triangles they meet, casts them whatever this says): where the scene has acceleration
 * structures, the rays the screen missed go through the scene's
 * triangles (`../lighting/rays/sceneTrace/`) instead of being marched through the field: from `reflectionHardwareRayTracingBias` (0.1 cm) along the ray, or from where the screen
 * stopped knowing it less `hardwareRayTracingPullbackBias` (the screen probes' shared one, 8 cm), off the surface by `reflectionHardwareRayTracingNormalBias`
 * (0.1 cm) along its normal as far as the ray leans on it, to the longest ray, culling the back faces of the primitives that are not
 * two-sided and passing the translucent ones but the panes the cards hold (`ST_MEET_CARDED`); the surface cache is read at the triangle it meets, with the cone of the ray, the
 * hit lit as the field's is where no card gives any light, and a trace that stopped after `surfaceCacheHardwareRayTracingMaxIterations`
 * triangles having met nothing keeping the field's answer (one that met a triangle keeps its hit's light). A ray that meets nothing goes on as a march's would: to the screen's far trace, which
 * begins where the ray leaves the scene trace's culling radius, then to the environment. Off, or where the scene has
 * no acceleration structures, the rays are marched through the global distance field. Whatever this says, the sharp rays the meshes' fields
 * stage answers (opaque, under the roughness and nearer than the distance at which the triangles give way, the dither above) go on through the
 * triangles where the scene's acceleration structures are held at no read — the meshes cut at run time always, a compiled scene's only where
 * the page or the level read its file already, none fetched for it —: a mirror shows a mesh near it by its triangles, on the screen or off it,
 * where the field rounds its edges and melts what is thinner than its voxels. Their walk starts near what they meet; the rough rays keep the fields.
 *
 * THE FIRST-PERSON STAND-INS (`reflectionHardwareRayTracingFirstPersonMinimumHitDistance`, 4 cm): the objects that stand, in the world,
 * for a first-person one are invisible to the camera, so the screen can miss them. A ray the screen missed, where one lies in its way, is
 * handed to the scene trace where it enters the bounding sphere of all the stand-ins, at least that far from its surface, so that the
 * scene trace has a chance to meet them while the screen still covers the distance that keeps the two copies of a mesh from meeting each other.
 *
 * THE DENOISER: a pixel resolves its reflection from the rays round it (`reflectionReconstruction`, over
 * `reflectionReconstructionRadius` pixels, weighing them on the roughness times `reflectionReconstructionRoughnessScale`), accumulates it over `reflectionMaxFramesAccumulated` images under a
 * clamp (`reflectionTemporal`, `reflectionNeighborhoodClampScale`, `reflectionHistoryDistanceThreshold`) and filters
 * it last where its history is young or noisy (`reflectionBilateralFilter`, over its lobe's footprint on the screen or, while young, a reach that narrows as
 * the history fills, `reflectionBilateralRadius` pixels at most, `reflectionBilateralSamples` neighbours, until the history holds its images, at least
 * `reflectionBilateralDisocclusionFrames`, and the depth weight `reflectionBilateralDepthWeightScale`); a lobe rougher than
 * `reflectionMaxRoughnessToTrace` casts no ray (a pixel of the subsurface or two-sided foliage models, past
 * `reflectionMaxRoughnessToTraceForFoliage`, −1 by default: the level's row), the probes' field answering it, over a fade of
 * `reflectionRoughnessFadeLength`.
 *
 * THE RAYS' DENSITY: the level's block of pixels a ray is traced for (`reflectionQuality`) is doubled by a quality
 * scale at the lowest end (`reflectionQualityScale`, at most 0.25: 2 × 2 pixels a ray) and, where the checkerboard is on
 * (`reflectionDownsampleCheckerboard`), kept one pixel high (2 × 1); the same scale, over 1, raises the neighbours' rays the
 * reconstruction reads (the level's count times the scale, at most 64). A global bias on every surface's roughness
 * (`reflectionSmoothBias`, 0.1, 0: none; DEVIATION, declared: the reference's default is none. Measured on long-district's pane of roughness 0.05: its lobe, one ray a pixel, frays every edge it mirrors and washes out a
 * facade's bars wherever the history is short; at 0.1 the bars show, the still image's drift falls from 0.17 % to 0.02 %, the cost stays within the noise, a lacquered floor of 0.03 holds as well, and a map of gloss between 0.02 and
 * 0.046 draws one width) pulls the smoother lobes of the rays toward a mirror, a smoothstep up to the bias; the accumulation and the last filter read the lobe so traced. The lights' highlights, traced translucency and the hit lighting's later bounces read the material's roughness.
 *
 * THE LOOK of the light a surface reflects, two art-direction knobs of the final composite (`reflectionContrast`, from 0.001 to 1, 1 by default;
 * `reflectionSpecularScale`, 0 or more, 1 by default: neither is physically correct, both are best left at 1): the light a pixel reflects, the rays' answer
 * and the rough light of the screen probes blended, is raised to the contrast about the mid grey (0.18, so that the overall exposure does not change)
 * and multiplied by the scale, before the environment BRDF weighs it; a pixel with a clear coat does it to its coat's light and to the light of its base lobe apart.
 *
 * THE SKYLIGHT LEAKING of the reflections' hits: the light a hit surface takes from the sky light whatever hides it, an art
 * direction knob that keeps interiors from going fully black (`reflectionSkylightLeaking`, from 0 to 1, 0 by default: none),
 * tinted by `reflectionSkylightLeakingTintRed`, `…Green`, `…Blue` (white), as a hit surface of the average albedo
 * `reflectionSkylightLeakingAverageAlbedo` (0.25) reflects the sky light's diffuse light at its normal; added to what the scene
 * stage returns — a hit of the scene at its normal, a ray that reaches the sky at the zero normal —, before its fog and
 * under the ceiling of a ray.
 *
 * THE STATISTICS (`reflectionStatistics`, false): whether the trace counts its rays — where each ended, the steps of each march —
 * in counters read back a few images late (`ReflectionFrameMetrics`), a diagnostic that costs atomics and a readback every image.
 * Off, the kernels are compiled without the counting and nothing is read back. A switch of the kernels: decided when the
 * world opens (`atOpen`), as the translucent shadow switches are; a write after the open is refused by name.
 *
 * THE FRONT LAYER of the transparents: the nearest transparent surface of a pixel is traced like an opaque one
 * (its own rays, history and filter) only where the level allows it and either the level asks for it or the
 * project does (`reflectionFrontLayer`, true by default, where the reference's project setting of its high quality translucency
 * reflections is off: a march of twelve steps across the screen gives a thin pane a grain of chance hits). One ray stands for
 * `reflectionFrontLayerDownsample` pixels a side over the opaque trace's block (1, the reference's; 2 casts four times fewer rays and frays a
 * pane's reflection of a far facade).
 * Without it a transparent surface reads the screen and the screen probes alone, never a ray.
 *
 * THE TRANSLUCENT SURFACES' REFLECTION OF THE SCENE (`reflectionTranslucencyRadianceCache`, true; `reflectionTranslucencyScreenQuality`, 0: twelve steps across the screen leave a thin pane a grain of chance hits): a blended, water or
 * transmissive fragment that is not the traced front layer reflects, along its mirror direction, in this order: the screen probes' radiance cache where it
 * covers the fragment's point (read through a cone of no width, its eight probes weighed by the fragment's place between them, the cache's level chosen by the noise of the fragment's pixel at
 * the frame modulo eight), else the environment through its lobe; then, where the quality is above 0 and the view was not cut, a march of the last lit image through the
 * depth pyramid in 12 steps (from no offset, rougher surfaces looking at coarser levels) whose hit, faded at the border of both images and by
 * `saturate(2 - 6.6 * roughness)`, replaces what the first answered by the share of its alpha. A device that grants fewer than 23 sampled textures a stage,
 * or a lighting data format other than `r11g11b10`, reflects the traced front layer or the environment alone, as before. The quality keeps the reference's range (0 to 4) but the march of a
 * translucent surface only tells 0 from above 0: its 12 steps are fixed, as the reference's are.
 */

/** The most neighbours the bilateral filter reads, whatever the setting asks. */
const BILATERAL_SAMPLES_MAX = 1024
const METRES_NOTE = 'a finite number of metres above 0'
const CENTIMETRES_NOTE = 'a finite number of centimetres of at least 0'
/** The least the first-person stand-ins' hand-off distance is held to, in centimetres: a zero distance would hand the ray off inside the surface it left. */
const LEAST_FIRST_PERSON_HIT_DISTANCE = 1e-8

/** The reflections' settings by field, each with the reference's default but those declared a DEVIATION; `'ultra'` the level. */
export const REFLECTION_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** How the reflections are traced: a level sets how many rays a pixel's reflection is made of
     *  and how the rays around it are read: medium a ray every 2x2 pixels, 3 neighbours read,
     *  minimum weight 1, no front layer, the screen only (no scene march, no far trace, no radiance
     *  cache); high a ray every 2x2 pixels, 3 neighbours read, minimum weight 1, the front layer
     *  when reflectionFrontLayer asks; ultra a ray every pixel, 5 neighbours read, minimum weight
     *  0, the front layer when reflectionFrontLayer asks; cinematic a ray every pixel, 5 neighbours
     *  read, minimum weight 0, the transparents' front layer traced. off traces no ray: every
     *  surface reads the world's probes alone, and the quality preset 'smooth' writes it,
     *  'balanced' and 'fine' write high; the preset 'cinematic' writes cinematic. true is the
     *  default level, false is off. Takes one of 'off', 'medium', 'high', 'ultra', 'cinematic',
     *  true or false. @defaultValue "ultra" */
    reflectionQuality: choice('reflectionQuality', DEFAULT_REFLECTION_LEVEL, REFLECTION_LEVELS),
    /** Whether a reflected ray first looks at what the screen shows (on by default): it marches the
     *  depth the image drew and reads the last lit image where it meets a surface. @defaultValue
     *  true */
    reflectionScreenTraces: flag('reflectionScreenTraces', true),
    /** Whether, where a scene trace runs, a screen hit on a surface the distance fields may hold is
     *  asked of it first (on by default, a declared deviation from the reference, so what a
     *  reflection shows does not follow what the camera sees); what the field does not hold or no
     *  card lights stays what the screen shows, and so does a hit whose ray's footprint is narrower
     *  than the field's voxels there, a mirror's: the field would draw it as blocks. off takes
     *  every hit, as the reference. @defaultValue true */
    reflectionScreenFieldlessOnly: flag('reflectionScreenFieldlessOnly', true),
    /** The iterations of the march a reflected ray makes of the depth pyramid before the scene
     *  answers (50 by default): a ray whose march spends them has hit nothing on the screen and
     *  goes on to the scene from where it stopped; a ray that goes behind a surface gives the
     *  screen up there. Takes a whole number of at least 1. @defaultValue 50 */
    reflectionScreenSteps: count('reflectionScreenSteps', 50, 1),
    /** The number of lanes of a subgroup (32 threads) that must still be marching the depth pyramid
     *  for the screen march of a reflected ray to go on (0 by default: never given up): when fewer
     *  are left, the rays still marching give the screen up where they stopped and go on to the
     *  scene. Takes a whole number of at least 0. @defaultValue 0 */
    reflectionScreenMinimumOccupancy: count('reflectionScreenMinimumOccupancy', 0, 0),
    /** How thick a surface of the screen march is, as a share of its depth (0.005 by default): a
     *  ray that passes behind a surface by more goes behind it, by less hits it. Takes a finite
     *  number above 0. @defaultValue 0.005 */
    reflectionRelativeDepthThickness: positive('reflectionRelativeDepthThickness', 0.005),
    /** How far, as a share of its depth (0.005 by default), the depth the last image holds where a
     *  screen hit lands may lie from the depth that hit is expected at there, for the screen to
     *  answer the hit: a hit on something the last image did not show at that place (it was hidden,
     *  or it moved) is refused, and the ray goes on to the scene. Takes a finite number above 0.
     *  @defaultValue 0.005 */
    reflectionHistoryDepthTestRelativeThickness: positive(
      'reflectionHistoryDepthTestRelativeThickness',
      0.005,
    ),
    /** Whether a reflected ray that left the outermost clipmap of the global distance field looks
     *  once more at what the screen shows, from there up to reflectionDistantScreenDistance, before
     *  the sky answers (on by default); it needs reflectionScreenTraces. false, it goes to the sky;
     *  a ray that reads the radiance cache past its distance takes the cache's light instead, and
     *  one the screen walked that far has nothing left to meet there: neither looks, the cache on
     *  or off (a declared deviation: the reference's rays never look while the cache is on).
     *  @defaultValue true */
    reflectionDistantScreenTraces: flag('reflectionDistantScreenTraces', true),
    /** The steps of that far screen trace (16 by default), taken in a straight line over the
     *  screen, jittered by noise. Takes a whole number of at least 1. @defaultValue 16 */
    reflectionDistantScreenSteps: count('reflectionDistantScreenSteps', 16, 1),
    /** Metres: how far that far screen trace goes along the ray from the surface (2000 by default).
     *  Takes a finite number of metres above 0. @defaultValue 2000 */
    reflectionDistantScreenDistance: positive('reflectionDistantScreenDistance', 2000, METRES_NOTE),
    /** Metres: how far a reflected ray marches the scene (2000 by default; a declared deviation
     *  from the reference, whose rays stop at the indirect light's screenProbeMaxTraceDistance), as
     *  far as the global distance field reaches, so what stands far off stays in a reflection when
     *  the screen does not show it. Takes a finite number of metres above 0. @defaultValue 2000 */
    reflectionMaxTraceDistance: positive('reflectionMaxTraceDistance', 2000, METRES_NOTE),
    /** How much the depth under the far screen trace may differ from the ray's, as a multiple of
     *  the slope between its steps (2 by default): more lets it hit what it would pass in front of
     *  or behind. Takes a finite number above 0. @defaultValue 2 */
    reflectionDistantScreenDepthThreshold: positive('reflectionDistantScreenDepthThreshold', 2),
    /** A shift of the far screen trace's jitter, in steps (0 by default). @defaultValue 0 */
    reflectionDistantScreenOffsetBias: number('reflectionDistantScreenOffsetBias', 0, ANY_NUMBER),
    /** Whether the rough reflections read the screen probes' radiance cache, where it is kept (true
     *  by default): a ray from a pixel the cache covers is shortened, the rougher the pixel the
     *  shorter, and where it meets nothing in that distance it takes the light the cache holds
     *  along it, instead of going on to the far trace and the environment. @defaultValue true */
    reflectionRadianceCache: flag('reflectionRadianceCache', true),
    /** Whether the cache is read through one probe of the eight round the point, drawn by the
     *  interpolation weights (true by default), or through the eight, weighed. @defaultValue
     *  true */
    reflectionRadianceCacheStochasticInterpolation: flag(
      'reflectionRadianceCacheStochasticInterpolation',
      true,
    ),
    /** The roughness from which the radiance cache is read at all (0.2 by default); a pixel
     *  smoother than it traces its whole ray. Takes a number from 0 to 1. @defaultValue 0.2 */
    reflectionRadianceCacheMinRoughness: number('reflectionRadianceCacheMinRoughness', 0.2, [0, 1]),
    /** The roughness at which the reflected rays are shortest (0.35 by default), held to at least
     *  the minimum. Takes a number from 0 to 1. @defaultValue 0.35 */
    reflectionRadianceCacheMaxRoughness: number(
      'reflectionRadianceCacheMaxRoughness',
      0.35,
      [0, 1],
    ),
    /** Centimetres: the shortest a reflected ray that reads the radiance cache goes, at the maximum
     *  roughness (1000 by default); never under the nearest the cache asks to be traced, never over
     *  the longest. Takes a finite number of centimetres of at least 0. @defaultValue 1000 */
    reflectionRadianceCacheMinTraceDistance: nonNegative(
      'reflectionRadianceCacheMinTraceDistance',
      1000,
      CENTIMETRES_NOTE,
    ),
    /** Centimetres: the longest a reflected ray that reads the radiance cache goes, at the minimum
     *  roughness (5000 by default); held to the indirect light's screenProbeMaxTraceDistance. Takes
     *  a finite number of centimetres of at least 0. @defaultValue 5000 */
    reflectionRadianceCacheMaxTraceDistance: nonNegative(
      'reflectionRadianceCacheMaxTraceDistance',
      5000,
      CENTIMETRES_NOTE,
    ),
    /** The width of the noise added to a pixel's roughness before it is compared with the cache's
     *  roughness bounds (0.05 by default), which spreads the change between the traced and the
     *  cached over a range. Takes a number from 0 to 1. @defaultValue 0.05 */
    reflectionRadianceCacheRoughnessFadeLength: number(
      'reflectionRadianceCacheRoughnessFadeLength',
      0.05,
      [0, 1],
    ),
    /** The scale of the sphere round each probe the reflections read the cache through, to correct
     *  the parallax (10 by default, from 1 to 100000). Takes a number from 1 to 100000.
     *  @defaultValue 10 */
    reflectionRadianceCacheReprojectionRadiusScale: number(
      'reflectionRadianceCacheReprojectionRadiusScale',
      10,
      [1, 100000],
    ),
    /** Whether a surface the scene trace hits takes the image the screen already lit where it
     *  agrees with the depth and faces the eye (0 by default): 0 never, 1 only where the screen is
     *  traced, 2 always. Takes a whole number from 0 to 2. @defaultValue 0 */
    reflectionSampleSceneColor: integer('reflectionSampleSceneColor', 0, [0, 2]),
    /** How close, as a share of its depth, a scene hit must lie to the depth the image drew to take
     *  the lit image (0.01 by default). Takes a finite number above 0. @defaultValue 0.01 */
    reflectionSampleSceneColorDepthThickness: positive(
      'reflectionSampleSceneColorDepthThickness',
      0.01,
    ),
    /** Degrees: how far a scene hit's face may turn from the eye and still take the lit image (85
     *  by default); 0 only a face squarely on, 180 every face. Takes a number from 0 to 180.
     *  @defaultValue 85 */
    reflectionSampleSceneColorNormalThreshold: number(
      'reflectionSampleSceneColorNormalThreshold',
      85,
      [0, 180],
    ),
    /** Whether the light a reflected ray brings back is fogged along its length by the scene's
     *  height fog (on by default), the sky over at least reflectionMinDistanceForFoggingSky, so a
     *  reflection shows what the eye would see there. @defaultValue true */
    reflectionHeightFog: flag('reflectionHeightFog', true),
    /** Whether a surface the scene trace hits is read on the finest page of its cards that is in
     *  the surface cache (on by default); off, on the coarsest page, which is always resident.
     *  @defaultValue true */
    reflectionHiResSurface: flag('reflectionHiResSurface', true),
    /** Whether the mirror rays go through the scene's triangles after the march of the global
     *  distance field (off by default: no WebGPU device traces rays in hardware, and walked by a
     *  compute program they cost several milliseconds an image; on, a thin thing a mirror shows
     *  near it keeps its shape; the hit lighting, which lights the triangles they meet, casts them
     *  whatever this says), where the scene has acceleration structures, once the program is
     *  compiled: those of an opaque surface of roughness 0.15 at most, near the eye, that came near
     *  a surface after leaving their own or met one, the field's answer standing for every other
     *  ray; off, every ray stays the field's but the sharp ones the meshes' fields answer, which
     *  go through the triangles where the scene holds them without a read. @defaultValue false */
    reflectionHardwareRayTracing: gatedFlag(
      'reflectionHardwareRayTracing',
      false,
      'rayTracingEnable',
    ),
    /** Centimetres a reflected ray through the scene's triangles goes along itself before it can
     *  hit (0.1 by default); used only with reflectionHardwareRayTracing. Takes a finite number of
     *  centimetres of at least 0. @defaultValue 0.1 */
    reflectionHardwareRayTracingBias: nonNegative(
      'reflectionHardwareRayTracingBias',
      0.1,
      CENTIMETRES_NOTE,
    ),
    /** Centimetres a reflected ray through the scene's triangles is moved off its surface along the
     *  normal, times how far the ray leans on it (0.1 by default); used only with
     *  reflectionHardwareRayTracing. Takes a finite number of centimetres of at least 0.
     *  @defaultValue 0.1 */
    reflectionHardwareRayTracingNormalBias: nonNegative(
      'reflectionHardwareRayTracingNormalBias',
      0.1,
      CENTIMETRES_NOTE,
    ),
    /** Centimetres of a ray the screen missed that the screen covers at least where the ray meets
     *  the sphere that holds the stand-ins of the first-person objects, before the scene's
     *  triangles take it (4 by default): the stand-ins are invisible to the camera, so the scene
     *  trace must be able to meet them, and the screen must still cover a distance that keeps a
     *  mesh from meeting its other copy; used only with a first-person object's stand-in in the
     *  scene. Takes a finite number of centimetres of at least 0. @defaultValue 4 */
    reflectionHardwareRayTracingFirstPersonMinimumHitDistance: nonNegative(
      'reflectionHardwareRayTracingFirstPersonMinimumHitDistance',
      4,
      CENTIMETRES_NOTE,
    ),
    /** Metres: the least length a ray that leaves the scene is fogged over (1000 by default), so
     *  the fog of the sky does not depend on how far the rays go. Takes a finite number of metres
     *  above 0. @defaultValue 1000 */
    reflectionMinDistanceForFoggingSky: positive(
      'reflectionMinDistanceForFoggingSky',
      1000,
      METRES_NOTE,
    ),
    /** The most radiance a reflected ray brings back, in the display's white, the radiance times
     *  the image's pre-exposure (40 by default): a ray that lights more is scaled down to it, so a
     *  bright spot is not a firefly in the reflection. Takes a finite number above 0. @defaultValue
     *  40 */
    reflectionMaxRayIntensity: positive('reflectionMaxRayIntensity', 40),
    /** Whether a pixel's reflection is accumulated over the images before it (on by default); off,
     *  it is the image's rays alone. @defaultValue true */
    reflectionTemporal: flag('reflectionTemporal', true),
    /** The images a pixel's reflection averages at most (12 by default); a mirror's read at rest up
     *  to eight times as many, one set for each turn of its rays' noise. Takes a whole number of at
     *  least 1. @defaultValue 12 */
    reflectionMaxFramesAccumulated: count('reflectionMaxFramesAccumulated', 12, 1),
    /** The width of the clamp that pulls the history back to the pixels round it, in standard
     *  deviations (1 by default): of those pixels, and, where the history is read at rest (a still
     *  view's one texel), of the pixel's own noise at their light where that is wider.
     *  @defaultValue 1 */
    reflectionNeighborhoodClampScale: number('reflectionNeighborhoodClampScale', 1, ANY_NUMBER),
    /** The directions a lobe's rays are drawn from before the sequence repeats (1024 by default).
     *  Takes a whole number of at least 1. @defaultValue 1024 */
    reflectionMaxRayDirections: count('reflectionMaxRayDirections', 1024, 1),
    /** From 0 on, the frame index every pass of the reflections draws its noise at — the rays'
     *  directions (modulo reflectionMaxRayDirections), the jitter of the blocks of pixels, the
     *  interleaved noise of the march, the reuse and the history test — is this index held, for
     *  debugging and to inspect the sampling patterns (-1 by default: it moves with the image).
     *  Takes a whole number from -1 to 2147483647. @defaultValue -1 */
    reflectionFixedStateFrameIndex: integer('reflectionFixedStateFrameIndex', -1, [
      -1,
      INT32_RANGE[1],
    ]),
    /** The relative depth past which a history texel is another surface (0.03 by default). Takes a
     *  finite number above 0. @defaultValue 0.03 */
    reflectionHistoryDistanceThreshold: positive('reflectionHistoryDistanceThreshold', 0.03),
    /** The radiance, in the display's white, past which the denoiser weighs a ray as about that
     *  much (10 by default): lower suppresses more fireflies and bright detail; 0 turns it off.
     *  Takes a finite number of at least 0. @defaultValue 10 */
    reflectionDenoiserTonemapRange: nonNegative('reflectionDenoiserTonemapRange', 10),
    /** Whether the blocks of pixels a ray is traced for are kept one pixel high (off by default):
     *  at a level that traces a ray for a block of 2 x 2 pixels they become 2 x 1, the ray's pixel
     *  alternating in a checkerboard from row to row and image to image: half the rays of a ray
     *  every pixel, but every row of the image keeps its own. @defaultValue false */
    reflectionDownsampleCheckerboard: flag('reflectionDownsampleCheckerboard', false),
    /** A scale of the density of the reflections' rays (1 by default, at least 0.25), the
     *  reference's quality of a post process volume: at 0.25 or less the level's blocks of pixels a
     *  ray is traced for are doubled to 2 x 2 pixels; above 1 the neighbours' rays the
     *  reconstruction reads grow with it, the level's count times the scale, up to 64. Takes a
     *  number of at least 0.25. @defaultValue 1 */
    reflectionQualityScale: number('reflectionQualityScale', 1, atLeast(0.25)),
    /** A bias on the roughness of the lobes the reflections trace (0.1 by default where the
     *  reference has none, 0: none): above 0, a roughness under the bias is pulled toward a mirror
     *  by a smoothstep (a roughness at or over the bias is kept), so 1 makes the lobes of every
     *  surface sharper; it applies to the lobe that is traced, its tile test, its rays, its
     *  reconstruction, its accumulation and its filter alike, not to the lights' highlights, traced
     *  translucency or the hit lighting's later bounces. Takes a finite number of at least 0.
     *  @defaultValue 0.1 */
    reflectionSmoothBias: nonNegative('reflectionSmoothBias', 0.1),
    /** Whether a pixel's reflection is made of the rays round it, each weighed by how well it
     *  samples the pixel's lobe (on by default); off, the pixel's own block alone. @defaultValue
     *  true */
    reflectionReconstruction: flag('reflectionReconstruction', true),
    /** Pixels: how far the reconstruction reaches for rays (8 by default). Takes a finite number of
     *  pixels above 0. @defaultValue 8 */
    reflectionReconstructionRadius: positive(
      'reflectionReconstructionRadius',
      8,
      'a finite number of pixels above 0',
    ),
    /** A scale of the roughness the reconstruction weighs the neighbours' rays on (1 by default):
     *  above 1 the rays of neighbours are blurred together more, which is not physically correct;
     *  the radius of the reconstruction keeps the surface's own roughness. Takes a finite number
     *  above 0. @defaultValue 1 */
    reflectionReconstructionRoughnessScale: positive('reflectionReconstructionRoughnessScale', 1),
    /** Whether a last filter blurs a pixel whose history is young or noisy by the pixels round it,
     *  across the surface (on by default; it is a part of the temporal pass, so it does nothing
     *  while reflectionTemporal is off). @defaultValue true */
    reflectionBilateralFilter: flag('reflectionBilateralFilter', true),
    /** Pixels: the most that filter reaches (8 by default); within it, the footprint on the screen
     *  of the lobe a pixel traces, or, while its history is young, this radius over the square root
     *  of its images plus one where wider. Takes a finite number of pixels above 0. @defaultValue
     *  8 */
    reflectionBilateralRadius: positive(
      'reflectionBilateralRadius',
      8,
      'a finite number of pixels above 0',
    ),
    /** The neighbours that filter reads (4 by default), and while a pixel's history is young twice
     *  as many over its images plus one, never fewer; used up to 1024 (a value above is clamped to
     *  1024). Takes a whole number of at least 0. @defaultValue 4 */
    reflectionBilateralSamples: count('reflectionBilateralSamples', 4, 0),
    /** The images of history that filter runs for at least while a pixel's history is young (2 by
     *  default): it runs until the history holds the images its roughness gives it, reading more
     *  neighbours across a wider angle of normals, weighing them by their luminance less the
     *  younger the history, their weight fading as it fills; 0 turns it off. Takes a whole number
     *  of at least 0. @defaultValue 2 */
    reflectionBilateralDisocclusionFrames: count('reflectionBilateralDisocclusionFrames', 2, 0),
    /** How strictly that filter keeps a neighbour to the pixel's own surface (10000 by default): a
     *  neighbour's weight falls as 2 to the minus this scale times the square of its distance from
     *  the pixel's plane over the pixel's depth; larger refuses a neighbour off the plane sooner, 0
     *  weighs every neighbour the same by depth. Takes a finite number of at least 0. @defaultValue
     *  10000 */
    reflectionBilateralDepthWeightScale: nonNegative('reflectionBilateralDepthWeightScale', 10000),
    /** The roughness past which a lobe casts no ray, the screen probes' rough light answering it
     *  (0.4 by default). Takes a number from 0 to 1. @defaultValue 0.4 */
    reflectionMaxRoughnessToTrace: number('reflectionMaxRoughnessToTrace', 0.4, [0, 1]),
    /** The same bar for a pixel of the subsurface or two-sided foliage models (a number from -1 to
     *  1, -1 by default: a negative value takes the level's row, 0.2 at high, 0.4 at ultra and
     *  cinematic; 0 or more replaces it): the roughness past which its lobe casts no ray, the
     *  screen probes' rough light answering it. Takes a number from -1 to 1. @defaultValue -1 */
    reflectionMaxRoughnessToTraceForFoliage: number(
      'reflectionMaxRoughnessToTraceForFoliage',
      -1,
      [-1, 1],
    ),
    /** The roughness band under reflectionMaxRoughnessToTrace over which a lobe's ray gives way to
     *  the probes (0.1 by default), used between 0.001 and 1 (a value outside is clamped to it).
     *  Takes a finite number above 0. @defaultValue 0.1 */
    reflectionRoughnessFadeLength: positive('reflectionRoughnessFadeLength', 0.1),
    /** The share of a lobe's grazing normals no ray is drawn from (0.1 by default): it removes the
     *  flicker of the dimmest, noisiest rays for a little of the lobe's energy. Takes a number from
     *  0 to 1. @defaultValue 0.1 */
    reflectionGGXSamplingBias: number('reflectionGGXSamplingBias', 0.1, [0, 1]),
    /** The contrast, from 0.001 to 1 (1 by default: none), the light an opaque surface reflects is
     *  raised to about the mid grey 0.18 before the environment BRDF weighs it, so that the overall
     *  exposure does not change: under 1 it flattens the reflections toward the grey. Takes a
     *  number from 0.001 to 1. @defaultValue 1 */
    reflectionContrast: number('reflectionContrast', 1, [0.001, 1]),
    /** A scale (1 by default, 0 or more) the light an opaque surface reflects is multiplied by,
     *  before the environment BRDF weighs it: above 1 the reflections are brighter, 0 removes them.
     *  Takes a finite number of at least 0. @defaultValue 1 */
    reflectionSpecularScale: nonNegative('reflectionSpecularScale', 1),
    /** Whether the nearest transparent surface of a pixel — glass, water — is traced like an opaque
     *  one, its own rays, history and filter (on by default; the reference's high quality
     *  translucency reflections, off in its project settings): true traces it where the level
     *  allows it (high, ultra and cinematic do; medium never), and the cinematic level traces it
     *  whatever this says. @defaultValue true */
    reflectionFrontLayer: flag('reflectionFrontLayer', true),
    /** The pixels a side one ray of the transparents' front layer stands for, over the opaque
     *  trace's block (1 by default: as densely as the opaque surfaces, as the reference does; 2
     *  casts four times fewer rays and frays a pane's reflection). Takes a whole number from 1 to
     *  4. @defaultValue 1 */
    reflectionFrontLayerDownsample: integer('reflectionFrontLayerDownsample', 1, [1, 4]),
    /** Whether a blended, water or transmissive surface that is not the traced front layer reads
     *  the screen probes' radiance cache along its mirror direction (true by default, the
     *  reference's translucency reflections from the radiance cache): where the cache covers the
     *  fragment's point with all eight probes round it, through a cone of no width, its eight
     *  probes weighed by the point's place between them; elsewhere, or off, it reflects the
     *  environment through its lobe. @defaultValue true */
    reflectionTranslucencyRadianceCache: flag('reflectionTranslucencyRadianceCache', true),
    /** The quality of the march of the last lit image a blended, water or transmissive surface
     *  reflects after the cache or the environment (0 by default, from 0 to 4, the reference's
     *  screen-space reflection quality): 0 turns it off, above 0 (1 to 4 alike: the steps are
     *  fixed, as the reference's are) a march of the depth pyramid in 12 steps (not on the image
     *  after a cut of the view, nor on the traced front layer) whose hit, faded at the borders of
     *  both images and by saturate(2 - 6.6 x roughness), replaces what the cache or the environment
     *  answered by the share of its alpha. Takes a whole number from 0 to 4. @defaultValue 0 */
    reflectionTranslucencyScreenQuality: integer('reflectionTranslucencyScreenQuality', 0, [0, 4]),
    /** The share, from 0 to 1, of the sky light's diffuse light that leaks onto every surface a
     *  reflected ray hits, whatever hides it (0 by default: none): an art-direction knob that keeps
     *  interiors from going fully black in a reflection. Takes a number from 0 to 1. @defaultValue
     *  0 */
    reflectionSkylightLeaking: number('reflectionSkylightLeaking', 0, [0, 1]),
    /** The red linear channel (1 by default) of the colour that tints the skylight leaking of the
     *  reflected hits. Takes a finite number of at least 0. @defaultValue 1 */
    reflectionSkylightLeakingTintRed: nonNegative('reflectionSkylightLeakingTintRed', 1),
    /** The green linear channel (1 by default) of the colour that tints the skylight leaking of the
     *  reflected hits. Takes a finite number of at least 0. @defaultValue 1 */
    reflectionSkylightLeakingTintGreen: nonNegative('reflectionSkylightLeakingTintGreen', 1),
    /** The blue linear channel (1 by default) of the colour that tints the skylight leaking of the
     *  reflected hits. Takes a finite number of at least 0. @defaultValue 1 */
    reflectionSkylightLeakingTintBlue: nonNegative('reflectionSkylightLeakingTintBlue', 1),
    /** The albedo, from 0 up (0.25 by default), a hit surface is taken to have when it reflects the
     *  leaking sky light: it scales reflectionSkylightLeaking; a hit no card lights, and the lit
     *  image does not show, reflects the sky light's diffuse light at its face by it, never black.
     *  Takes a finite number of at least 0. @defaultValue 0.25 */
    reflectionSkylightLeakingAverageAlbedo: nonNegative(
      'reflectionSkylightLeakingAverageAlbedo',
      0.25,
    ),
    /** Whether the reflections count their rays — where each ended, the steps of each march — in
     *  counters read back a few images late and published with the frame's metrics (off by default:
     *  a diagnostic that costs atomic counts and a readback every image; off, the kernels are
     *  compiled without the counting). @defaultValue false */
    reflectionStatistics: atOpen(flag('reflectionStatistics', false)),
    ...TRACED_TRANSLUCENCY_RULES,
    ...HIT_LIGHTING_RULES,
  }))()
/** The field of one setting of the reflections. */
export type ReflectionField = keyof typeof REFLECTION_RULES
/** The reflections' settings as a host writes them, by their fields: each its value, or nothing for
 *  its default. */
export type ReflectionOptions = SettingOptions<typeof REFLECTION_RULES>
/** The values of the reflections' settings, resolved. */
export type ReflectionValues = SettingValues<typeof REFLECTION_RULES>

/** What the scene's single-layer water asks of the front layer's trace (`singleLayerWaterOptions.ts`): the side
 *  of the blocks of pixels it is traced for, across and down (`singleLayerWaterReflectionDownsample`, a block of one row with `singleLayerWaterReflectionCheckerboard`), whether its
 *  reconstruction (`singleLayerWaterReflectionReconstruction`), its temporal pass and its bilateral pass run
 *  (`singleLayerWaterReflectionDenoising`; the temporal pass of the screen technique is
 *  `singleLayerWaterReflectionTemporal`), and whether it marches the scene and looks again at the screen past it (not the screen technique's, which is
 *  the screen's march alone). */
export interface WaterFrontSettings {
  block: readonly [number, number]
  reconstruction: boolean
  temporal: boolean
  bilateral: boolean
  sceneTraces: boolean
  distantTraces: boolean
}

/** What a view's reflection rays are spent on: every number the trace reads, in the tracer's units. */
export interface ReflectionSettings {
  /** The traced translucency's settings, resolved (`tracedTranslucencyOptions.ts`). */
  traced: TracedTranslucencyValues
  /** The hit lighting of the reflections' hits (`hitLightingOptions.ts`). */
  hit: HitLightingSettings
  /** The level the settings were resolved at, and whether the view traces at all: false at `'off'`. */
  level: ReflectionLevel
  enabled: boolean
  /** The level's row: the blocks a ray is traced for, across (`block`) and down (`blockY`: the same unless the
   *  checkerboard keeps it at one pixel), the neighbours' rays a pixel reads at most, and the
   *  least share of its own weight they weigh. */
  block: number
  blockY: number
  reconstructionSamples: number
  reconstructionMinWeight: number
  /** Whether the transparents' front layer is traced: where the level allows it and the level or the project asks for it. */
  frontLayer: boolean
  /** The translucent surfaces' reflection of the scene (`reflectionTranslucencyRadianceCache`, `reflectionTranslucencyScreenQuality`): whether they read the
   *  screen probes' radiance cache along their mirror direction (with the cache on), and the quality of the march of the last lit image they look at (0: none). */
  translucencyCache: boolean
  translucencyScreenQuality: number
  /** The same for the front layer's trace: the side of its blocks of pixels, and whether its reconstruction,
   *  temporal and bilateral passes run. Those of the opaque trace (`block`, `reconstruction`, `temporal`,
   *  `bilateral`) unless the scene's water asks for the front layer (`WaterFrontSettings`). */
  frontBlock: readonly [number, number]
  frontReconstruction: boolean
  frontTemporal: boolean
  frontBilateral: boolean
  frontSceneTraces: boolean
  frontDistantTraces: boolean
  /** The iterations of the screen march, and of the far one; the lanes of a subgroup that must still be marching for the screen march to go on
   *  (0: no such test). */
  screenSteps: number
  screenMinimumOccupancy: number
  distantSteps: number
  /** Whether the screen is traced, the scene, and whether the screen looks again past the field; whether a hit
   *  the screen agrees with takes the lit image; whether the lighting is fogged along its ray. */
  screenTraces: boolean
  sceneTraces: boolean
  distantTraces: boolean
  /** Whether rays are marched through the global distance field: the level traces and the scene trace is on
   *  (the field then takes the sizes of rays marched through it, `sizeForTraces`). */
  marchesField: boolean
  /** A screen hit on a surface the distance fields may hold is asked of the scene trace first, where one runs (`reflectionScreenFieldlessOnly`). */
  screenFieldlessOnly: boolean
  sampleSceneColor: boolean
  heightFog: boolean
  /** Whether a scene hit reads the finest pages of the cards that are in the atlas, or the coarsest, always resident. */
  hiResSurface: boolean
  /** Whether the rays the screen missed go through the scene's triangles where the scene has acceleration structures, and, in metres, the least
   *  a ray goes along itself, how far the ray's start is moved off its surface along the normal as far as it leans on it, and how far the start
   *  the screen stopped knowing it at is pulled back. */
  hardwareTraces: boolean
  hardwareBias: number
  hardwareNormalBias: number
  hardwarePullbackBias: number
  /** The least distance, in metres, at which a ray the screen missed is handed to the scene trace where it meets the sphere that holds the
   *  stand-ins of the first-person objects. */
  firstPersonMinimumHitDistance: number
  /** The radiance cache the rough reflections read (`reflectionRadianceCache` with the screen probes' cache on): the roughness the rays begin to be shortened
   *  at and the one they are shortest at, the roughness noise's width, the longest and the shortest a shortened ray goes in metres (the shortest held to the
   *  longest, the longest to the view's longest ray), whether the probes are drawn stochastically, and the scale of the sphere they are read through. */
  radianceCache: boolean
  radianceCacheStochastic: boolean
  radianceCacheMinRoughness: number
  radianceCacheMaxRoughness: number
  radianceCacheFade: number
  radianceCacheMaxDistance: number
  radianceCacheMinDistance: number
  radianceCacheRadiusScale: number
  /** The metres a ray leaves a surface by at least, and the far trace's length. */
  surfaceBias: number
  distantDistance: number
  /** The thickness of a surface of the screen march in its depth, the thickness a hit's place in the last image's depth may differ
   *  from the depth the hit is expected at by, the far trace's slope tolerance and offset
   *  bias, the longest ray in metres, the most radiance a ray brings back. */
  relativeThickness: number
  historyDepthThickness: number
  distantTolerance: number
  distantOffsetBias: number
  traceDistance: number
  maxRayIntensity: number
  /** The depth thickness and the cosine of the angle a hit's face may turn from the eye to take the lit image, and
   *  the metres from which a ray that leaves the scene is fogged. */
  sampleDepthThickness: number
  sampleFacing: number
  fogSkyDistance: number
  /** The denoiser: its three passes, the images a history holds, the clamp's scale, the sequence of ray directions
   *  (its period), the history's distance threshold, the tonemap range, the reconstruction's radius, the bilateral
   *  filter's radius, taps (held to 1024), disocclusion frames and depth weight scale, the roughness past which a lobe casts no ray,
   *  the fade to it and the sampling's bias. */
  temporal: boolean
  reconstruction: boolean
  bilateral: boolean
  historyFrames: number
  clampScale: number
  rayDirections: number
  /** The frame index the view's noise is held at, for debugging (`reflectionFixedStateFrameIndex`): from 0 on, the index of every pass of the reflections; -1, none. */
  fixedStateFrameIndex: number
  historyDistance: number
  tonemapRange: number
  reconstructionRadius: number
  /** The scale of the roughness the reconstruction weighs the neighbours' rays on. */
  reconstructionRoughnessScale: number
  bilateralRadius: number
  bilateralSamples: number
  /** The images of history under which the bilateral filter boosts itself (the setting, held to the images a history holds), and
   *  the scale of its depth weight. */
  disocclusionFrames: number
  bilateralDepthScale: number
  maxRoughness: number
  /** The same bar for the pixels of the thin transmission (the subsurface and two-sided foliage models). */
  maxRoughnessFoliage: number
  /** The roughness past which the screen probes read the rough specular of those pixels no more: the probes' setting
   *  (`screenProbeMaxRoughnessToEvaluateRoughSpecularForFoliage`) where it names one, else the level's row, which sets it with the bar above. */
  maxRoughnessEvaluateFoliage: number
  roughnessFade: number
  samplingBias: number
  /** The look of the light a pixel reflects: the contrast it is raised to about the mid grey and the scale it is multiplied by, before the environment BRDF weighs it. */
  contrast: number
  specularScale: number
  /** The global bias that pulls every surface's roughness toward a mirror (0: none). */
  smoothBias: number
  /** The share of the sky light's diffuse light that leaks onto a hit of the scene, whatever hides it, by channel: the leaking times
   *  its tint (zero by default). The screen probes' rays take it as it is; the reflections multiply it by `skylightLeakAlbedo`. */
  skylightLeakColor: readonly [number, number, number]
  /** The albedo a hit surface is taken to have when it reflects the leaking sky light: it scales `skylightLeakColor` in the reflections only. */
  skylightLeakAlbedo: number
}

/** Whether the reflections cast their mirror rays through the scene's triangles where the scene has acceleration structures: asked
 *  (`reflectionHardwareRayTracing`), and marched through the field first, the scene stage taking the rays the march leaves. */
export const castsSceneRays = (
  settings: Pick<ReflectionSettings, 'hardwareTraces' | 'marchesField'>,
) => settings.hardwareTraces && settings.marchesField

type Density = ReturnType<typeof densityOf>

/** The blocks of pixels a ray is traced for, across and down, and the neighbours' rays the reconstruction reads at most: the level's
 *  row, its block doubled (two at most) by a quality scale of 0.25 or less, its height kept at one pixel by the checkerboard,
 *  its count raised by the scale, from the level's own up to 64. */
function densityOf(values: ReflectionValues, knobs: ReflectionKnobs) {
  const scale = values.reflectionQualityScale
  const block = clamp(knobs.downsample * (scale <= 0.25 ? 2 : 1), 1, 2)
  return {
    block,
    blockY: values.reflectionDownsampleCheckerboard ? 1 : block,
    samples: clamp(
      Math.round(scale * knobs.reconstructionSamples),
      knobs.reconstructionSamples,
      64,
    ),
  }
}

/** The channels of the skylight leaking a hit takes: its strength times its tint. */
function skylightLeakColorOf(values: ReflectionValues): readonly [number, number, number] {
  const strength = values.reflectionSkylightLeaking
  return [
    strength * values.reflectionSkylightLeakingTintRed,
    strength * values.reflectionSkylightLeakingTintGreen,
    strength * values.reflectionSkylightLeakingTintBlue,
  ]
}

type FrontLayerSettings = Pick<
  ReflectionSettings,
  | 'frontLayer'
  | 'frontBlock'
  | 'frontReconstruction'
  | 'frontTemporal'
  | 'frontBilateral'
  | 'frontSceneTraces'
  | 'frontDistantTraces'
>

/** The settings of the front layer: the level's knobs, over which the water's own side and settings win. Its blocks are the opaque
 *  trace's (`density`): the front layer is traced at the factor of the opaque pass, its quality scale and its checkerboard included. */
function frontLayerOf(
  values: ReflectionValues,
  probes: ScreenProbeSettings,
  enabled: boolean,
  knobs: ReflectionKnobs,
  density: Density,
  water?: WaterFrontSettings,
): FrontLayerSettings {
  return {
    frontLayer:
      enabled &&
      (!!water ||
        (knobs.frontLayerAllowed && (knobs.frontLayerTraced || values.reflectionFrontLayer))),
    frontBlock: water
      ? water.block
      : values.reflectionFrontLayerDownsample > 1
        ? [
            density.block * values.reflectionFrontLayerDownsample,
            density.block * values.reflectionFrontLayerDownsample,
          ]
        : [density.block, density.blockY],
    frontReconstruction: values.reflectionReconstruction && (water?.reconstruction ?? true),
    frontTemporal: values.reflectionTemporal && (water?.temporal ?? true),
    // The translucent surfaces' denoiser runs its spatial filter whatever its temporal pass does (LumenReflections.cpp:2247-2248), unlike the opaque one's.
    frontBilateral: values.reflectionBilateralFilter && (water?.bilateral ?? true),
    frontSceneTraces:
      probes.values.screenProbeSceneTraces && knobs.sceneTraces && (water?.sceneTraces ?? true),
    frontDistantTraces:
      values.reflectionDistantScreenTraces &&
      values.reflectionScreenTraces &&
      knobs.sceneTraces &&
      (water?.distantTraces ?? true),
  }
}

/**
 * The reflections' settings `values` over the screen probes' `probes` — the scene trace's switch, the bias a ray
 * leaves a surface by is the reference's shared one, the probes' own —: the numbers the
 * trace reads. The one derivation of the level's row: a level that traces holds its block, its reconstruction's
 * samples and weight; `'off'` casts no ray (a lobe rougher than zero traces nothing), the default row's values
 * standing in the numbers the view still reads. `water`: the scene holds single-layer water whose reflection
 * the front layer carries (`singleLayerWaterReflection`): the front layer is then traced at every level that
 * traces, whatever `reflectionFrontLayer` says, in blocks of the water's own side, with the
 * reconstruction, the denoising and the scene trace the water's settings leave on (`frontBlock`,
 * `frontReconstruction`, `frontTemporal`, `frontBilateral`, `frontSceneTraces`, `frontDistantTraces`).
 */
export function resolveReflections(
  values: ReflectionValues,
  probes: ScreenProbeSettings,
  water?: WaterFrontSettings,
): ReflectionSettings {
  const level = values.reflectionQuality
  const enabled = level !== 'off'
  const knobs = REFLECTION_LEVEL_KNOBS[enabled ? level : DEFAULT_REFLECTION_LEVEL]
  const density = densityOf(values, knobs)
  const hit = hitLightingOf(values)
  return {
    traced: values,
    hit,
    level,
    enabled,
    block: density.block,
    blockY: density.blockY,
    reconstructionSamples: density.samples,
    reconstructionMinWeight: knobs.reconstructionMinWeight,
    ...frontLayerOf(values, probes, enabled, knobs, density, water),
    ...marchOf(values, probes, knobs),
    // The hit lighting lights the triangles these rays meet: asking it asks them.
    hardwareTraces: values.reflectionHardwareRayTracing || hit.on,
    marchesField: enabled && probes.values.screenProbeSceneTraces && knobs.sceneTraces,
    ...denoiserOf(values),
    ...lobeOf(values, probes, knobs, enabled),
  }
}

/** The settings of the rays' march: the screen's, the scene's and the far trace's budgets and tolerances, what a hit takes of the lit
 *  image, the hardware rays' biases (in metres) and the fog and the ceiling a ray's radiance is held to. */
function marchOf(values: ReflectionValues, probes: ScreenProbeSettings, knobs: ReflectionKnobs) {
  const screenTraces = values.reflectionScreenTraces
  const sample = values.reflectionSampleSceneColor
  const cache = radianceCacheOf(values, probes, knobs)
  return {
    screenSteps: values.reflectionScreenSteps,
    screenMinimumOccupancy: values.reflectionScreenMinimumOccupancy,
    distantSteps: values.reflectionDistantScreenSteps,
    screenTraces,
    screenFieldlessOnly: values.reflectionScreenFieldlessOnly,
    // A level that stops at the screen (`knobs.sceneTraces`) marches no scene, looks at no far screen and reads no cache.
    sceneTraces: probes.values.screenProbeSceneTraces && knobs.sceneTraces,
    // The cache on or off: the rays that read it cast no far trace, which the trace tells ray by ray (`reflectionCached`, `seen.ts`).
    distantTraces: values.reflectionDistantScreenTraces && screenTraces && knobs.sceneTraces,
    sampleSceneColor: sample === 2 || (sample === 1 && screenTraces),
    heightFog: values.reflectionHeightFog,
    hiResSurface: values.reflectionHiResSurface,
    hardwareBias: values.reflectionHardwareRayTracingBias / CENTIMETRES_PER_METRE,
    hardwareNormalBias: values.reflectionHardwareRayTracingNormalBias / CENTIMETRES_PER_METRE,
    hardwarePullbackBias: probes.values.hardwareRayTracingPullbackBias,
    firstPersonMinimumHitDistance:
      Math.max(
        values.reflectionHardwareRayTracingFirstPersonMinimumHitDistance,
        LEAST_FIRST_PERSON_HIT_DISTANCE,
      ) / CENTIMETRES_PER_METRE,
    surfaceBias: probes.values.screenProbeSurfaceBias,
    distantDistance: values.reflectionDistantScreenDistance,
    relativeThickness: values.reflectionRelativeDepthThickness,
    historyDepthThickness: values.reflectionHistoryDepthTestRelativeThickness,
    distantTolerance: values.reflectionDistantScreenDepthThreshold,
    distantOffsetBias: values.reflectionDistantScreenOffsetBias,
    ...cache,
    translucencyCache: values.reflectionTranslucencyRadianceCache && probes.radianceCache,
    translucencyScreenQuality: values.reflectionTranslucencyScreenQuality,
    traceDistance: values.reflectionMaxTraceDistance,
    maxRayIntensity: values.reflectionMaxRayIntensity,
    sampleDepthThickness: values.reflectionSampleSceneColorDepthThickness,
    sampleFacing: Math.cos(values.reflectionSampleSceneColorNormalThreshold * DEG2RAD),
    fogSkyDistance: values.reflectionMinDistanceForFoggingSky,
  }
}

/** The radiance cache the rough reflections read, the reference's holds on its numbers: the roughness it ends at not under the one it begins at, the
 *  longest ray not past the probes' longest (`screenProbeMaxTraceDistance`), the shortest not past the longest. */
function radianceCacheOf(
  values: ReflectionValues,
  probes: ScreenProbeSettings,
  knobs: ReflectionKnobs,
) {
  const least = values.reflectionRadianceCacheMinRoughness
  const longest = Math.min(
    values.reflectionRadianceCacheMaxTraceDistance / CENTIMETRES_PER_METRE,
    probes.values.screenProbeMaxTraceDistance,
  )
  return {
    radianceCache: values.reflectionRadianceCache && probes.radianceCache && knobs.sceneTraces,
    radianceCacheStochastic: values.reflectionRadianceCacheStochasticInterpolation,
    radianceCacheMinRoughness: least,
    radianceCacheMaxRoughness: Math.max(values.reflectionRadianceCacheMaxRoughness, least),
    radianceCacheFade: values.reflectionRadianceCacheRoughnessFadeLength,
    radianceCacheMaxDistance: longest,
    radianceCacheMinDistance: Math.min(
      values.reflectionRadianceCacheMinTraceDistance / CENTIMETRES_PER_METRE,
      longest,
    ),
    radianceCacheRadiusScale: values.reflectionRadianceCacheReprojectionRadiusScale,
  }
}

/** The settings of the denoiser: its three passes, the history it keeps and the radii, taps and weights of its filters. */
function denoiserOf(values: ReflectionValues) {
  return {
    temporal: values.reflectionTemporal,
    reconstruction: values.reflectionReconstruction,
    bilateral: values.reflectionTemporal && values.reflectionBilateralFilter,
    historyFrames: values.reflectionMaxFramesAccumulated,
    clampScale: values.reflectionNeighborhoodClampScale,
    rayDirections: values.reflectionMaxRayDirections,
    fixedStateFrameIndex: values.reflectionFixedStateFrameIndex,
    historyDistance: values.reflectionHistoryDistanceThreshold,
    tonemapRange: values.reflectionDenoiserTonemapRange,
    reconstructionRadius: values.reflectionReconstructionRadius,
    reconstructionRoughnessScale: values.reflectionReconstructionRoughnessScale,
    bilateralRadius: values.reflectionBilateralRadius,
    bilateralSamples: Math.min(values.reflectionBilateralSamples, BILATERAL_SAMPLES_MAX),
    disocclusionFrames: Math.min(
      values.reflectionBilateralDisocclusionFrames,
      values.reflectionMaxFramesAccumulated,
    ),
    bilateralDepthScale: values.reflectionBilateralDepthWeightScale,
  }
}

/** The settings of the lobes a ray is cast for: the roughness past which one casts none (the foliage's bar a setting names, else the level's
 *  row), the fade to it, the sampling's and the smooth bias and the skylight leaking. */
function lobeOf(
  values: ReflectionValues,
  probes: ScreenProbeSettings,
  knobs: ReflectionKnobs,
  enabled: boolean,
) {
  const foliage = values.reflectionMaxRoughnessToTraceForFoliage
  const evaluated = probes.values.screenProbeMaxRoughnessToEvaluateRoughSpecularForFoliage
  return {
    maxRoughness: enabled ? values.reflectionMaxRoughnessToTrace : 0,
    maxRoughnessFoliage: enabled ? (foliage >= 0 ? foliage : knobs.maxRoughnessFoliage) : 0,
    maxRoughnessEvaluateFoliage: evaluated >= 0 ? evaluated : knobs.maxRoughnessEvaluateFoliage,
    // Held to a thousandth up to one, as the width it is divided by.
    roughnessFade: clamp(values.reflectionRoughnessFadeLength, 0.001, 1),
    samplingBias: values.reflectionGGXSamplingBias,
    contrast: values.reflectionContrast,
    specularScale: values.reflectionSpecularScale,
    smoothBias: values.reflectionSmoothBias,
    skylightLeakColor: skylightLeakColorOf(values),
    skylightLeakAlbedo: values.reflectionSkylightLeakingAverageAlbedo,
  }
}

/** The settings of nothing written: every default, the screen probes' too. */
export const defaultReflections = () =>
  resolveReflections(
    resolveSettings(REFLECTION_RULES, {}),
    resolveScreenProbes(resolveSettings(SCREEN_PROBE_RULES, {})),
  )
