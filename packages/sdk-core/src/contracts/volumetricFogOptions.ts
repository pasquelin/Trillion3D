import { clamp } from '../../../math/src/scalar/reals.ts'
import {
  ANY_NUMBER,
  atOpen,
  choiceSetting as choice,
  countSetting as count,
  flagSetting as flag,
  integerSetting as integer,
  nonZeroSetting as nonZero,
  positiveSetting as positive,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * The run-time settings of the fog (`SceneHeightFog`, `../scene/core/fogHeight.ts`) and of its
 * volume (`SceneVolumetricFog`, `../scene/core/fogVolumetric.ts`): how finely the volume's grid cuts
 * the screen and the distance, the switches of the way it is lit and kept from one image to the
 * next, and the switches of the fog as a whole. The scene says whether the volume is on and what it
 * is made of; these are the engine's own, read again at each image, as `./settingRules.ts` says of
 * run-time settings.
 *
 * The grid is the quality. A level names the cell's side in pixels, the cells along the depth and
 * the lighting samples a cell takes where its history is missing, `off` none: no volume at all,
 * the analytic fog alone. The default is `high`, the level every quality group starts at (the
 * third of four, as the other families take theirs): 8 pixels, 128 slices, 4 samples. Every other
 * number is a setting of its own with its default, so that none is a
 * constant: the history's share, the moving samples, the spread of the depth slices, how far a
 * cell's sample is lifted off the depth buffer. The quality presets write the
 * level (`../runtime/qualityLevels.ts`).
 *
 * Five switches are the fog's as a whole, not the volume's: whether any fog is drawn, whether the
 * atmosphere's light adds to it, whether it is made to match the volume, whether an orthographic
 * view measures its height from the view's own, and whether the sky light's capture lights it. The
 * engines that fixed them keep the last four as project settings that choose a program; here they
 * are read at each image, which a program that had been chosen would answer the same. Rectangle lights light the volume by their form factor and
 * darken it by their shadow map (`volumetricFogLocalShadows`), and the functions of light multiply
 * the colour of the sun and, where `lightPatternFog` is set, of each local light
 * (`./lightPatternOptions.ts`). Of the systems those engines keep around the volume,
 * the fog spheres' culling has two the engine's not: its run on a queue of its own — the pass runs with the frame's
 * others — and the debug view of each tile's count of volumes; no setting stands for either.
 */

/** The volume's quality levels, `off` first, then coarsest to finest. */
const VOLUMETRIC_FOG_LEVELS = ['off', 'low', 'high', 'ultra'] as const
/** A quality level of the volume. */
export type VolumetricFogLevel = (typeof VOLUMETRIC_FOG_LEVELS)[number]
/** The level the engine draws at when none is named. */
const DEFAULT_VOLUMETRIC_FOG_LEVEL = 'high' satisfies VolumetricFogLevel

/** What a level fixes: the side of a cell in pixels, the cells along the depth, and the lighting
 *  samples a cell takes where its history is missing (1, 4, 8 or 16). */
export interface VolumetricFogKnobs {
  readonly cellSize: number
  readonly sliceCount: number
  readonly rebuildSamples: number
}

/** The knobs of each level that draws a volume; `off` draws none. */
const VOLUMETRIC_FOG_LEVEL_KNOBS = {
  low: { cellSize: 16, sliceCount: 64, rebuildSamples: 4 },
  high: { cellSize: 8, sliceCount: 128, rebuildSamples: 4 },
  ultra: { cellSize: 4, sliceCount: 128, rebuildSamples: 16 },
} as const satisfies Record<Exclude<VolumetricFogLevel, 'off'>, VolumetricFogKnobs>

/** The knobs of a level: none for `off`. */
export const volumetricFogKnobs = (level: VolumetricFogLevel): VolumetricFogKnobs | undefined =>
  level === 'off' ? undefined : VOLUMETRIC_FOG_LEVEL_KNOBS[level]

/** The ways the fog may be drawn into textures of its own: when the scene asks for it, never, always. */
const FOG_OWN_COMPOSITE = ['auto', 'off', 'on'] as const

/** The filters a surface may read the volume through: the plain trilinear one, a cubic one in the
 *  plane of the screen, or in the depth too. */
export const VOLUMETRIC_FOG_FILTERS = ['trilinear', 'bicubic', 'tricubic'] as const

/** The volume's run-time settings by field, each with the engines' default:
 *  `volumetricFogQuality`, the level (`VOLUMETRIC_FOG_LEVELS`), `high`;
 *  `volumetricFogReadFilter`, how a surface reads the volume, `tricubic` — a cubic B-spline across
 *  the screen, the depth filtered too: on the coarse cells (16 pixels at `low`) the trilinear read turns
 *  the contour of a slanting edge (a spot's cone, a fog sphere's rim) at every column of texel
 *  centres, stairs a cell wide, where the B-spline's slope runs on; it costs eight trilinear reads
 *  of the volume for the one of `trilinear` (four for `bicubic`) at each read that follows it — a
 *  pixel of each pass that lays the fog, two a pixel of the clouds, a step of a density volume's
 *  march that fogs each step —, and no texture or pass more; the translucent layers always read
 *  it trilinear, one read a fragment;
 *  `volumetricFogUsesHistory`, on — the volume of the image before is blended into this one;
 *  `volumetricFogMovesSamples`, on — each image's lighting samples sit elsewhere in the cell, the blend
 *  averaging them;
 *  `volumetricFogHistoryShare`, 0.9 — the share of the history kept, any number: a share past 1
 *  or below 0 extrapolates the history, as the engines that fixed it let it;
 *  `volumetricFogSliceSpread`, 32 — how the slices are spread along the depth, more of
 *  them near the eye the smaller it is, any number but 0 (the slices divide by it; a negative one
 *  puts them nearer the far end);
 *  `volumetricFogGlow`, on — the fog's own light is read;
 *  `volumetricFogSkipHidden`, on — a cell wholly behind the surfaces of its pixels is not
 *  lit;
 *  `volumetricFogLampSoftening`, 1 — the share of a cell's size added to the distance a local
 *  light's inverse-square falloff is taken at, against the spike near the light;
 *  `volumetricFogSampleScatter`, 0 — a random offset, in cells, added to each lighting sample;
 *  `volumetricFogSurfaceLift`, 0.5 — in cells, how far a cell's sample is moved out of the
 *  depth buffer along the depth, any negative number not at all;
 *  `volumetricFogLiftRange`, 1 — in cells, how far a sample behind the depth buffer is still
 *  brought forward;
 *  `volumetricFogVoxelizationSlicesPerPass`, 8 — the slices of an object voxelised into the volume
 *  (`../scene/volume/contracts.ts`) that make one pass, at least 1;
 *  `volumetricFogVoxelizationShowOnlyPass`, −1 — from 0, the one pass of each object that is
 *  voxelised, to see where the passes lie; −1 all of them;
 *  `volumetricFogEdgeFade`, 0 — where above 0, the edge of a spot's cone and of a rectangle's
 *  plane fade over that many cells, so that they flicker less;
 *  `volumetricFogReadJitter`, 0 — a random offset, in cells, of the point a surface reads the
 *  volume at, which hides the cells' pixelisation;
 *  `volumetricFogLocalShadows`, on — a point, spot or rectangle light whose shadow darkens the fog (its
 *  `shadowsFog`) reads its shadow map in the volume; off, every local light lights it whole, the sun
 *  keeping its own;
 *  `volumetricFogTracedLightInjection`, off — the sun and the local lights that cast their shadow by rays (`rayTracedShadows`,
 *  `castRayTracedShadow`) are shadowed in the volume by a ray from each cell's first sample through the scene's triangles (the first 32 lights of the light buffer),
 *  the sun's ray multiplying its other shadows, a local light's replacing its shadow map;
 *  `volumetricFogAreaLightTexture`, off — a rectangle light that names a picture (`SceneLight.sourceTexture`) tints its light in the
 *  volume by the picture's colour where the ray from the cell meets the face;
 *  `fogSphereSupport`, on — the project switch of the fog spheres (`../scene/fogSphere/contracts.ts`),
 *  decided when the world opens (`atOpen`: a write after it is refused by name): off, no program holds any of
 *  their code, and no pass, buffer or block is made for them; the objects can still be declared;
 *  `fogSpheres`, on — the fog spheres of the scene are drawn;
 *  `fogSphereInVolume`, on — where the scene's fog has a volume, the fog spheres are
 *  voxelised into it, under its light, and the analytic law draws only what lies past the volume's far
 *  end; off, they are drawn by the analytic law alone, whole, over the finished fog, the volume's light
 *  too;
 *  `fogSphereMaxVolumeDensity`, 1 — the most extinction a fog sphere gives a cell of the
 *  volume, per metre, 0 or more (held to it): the engines that fixed it write 0.01 per centimetre, the
 *  density of a volume's bottom, where its height law is steepest, making the volume's history leak;
 *  `fogSphereStartDistance`, 10 — the distance from the eye, metres, before which no fog sphere shows, whatever its own: 1000 centimetres of the engines that fixed it, held to 0.1 or more;
 *  `fogSphereMaxCount`, 32 — the most fog spheres a view draws, the nearest and those of the
 *  highest priority kept, held to 1…256;
 *  `fogSphereTileSize`, 128 — the side, in pixels, of the tiles of the screen the fog spheres
 *  are culled by: each tile keeps the list of the volumes over it, and a pixel or a cell walks the list
 *  of its tile alone; held to 8…512, the lists made for the tile grid the view cuts and only while a
 *  view draws a volume;
 *  `fogSphereUsesDepthPyramid`, on — a tile's list drops a volume that lies wholly behind the
 *  surfaces the depth pyramid holds over the volume's footprint; off, or with no pyramid for the image, the
 *  tile's frustum alone culls;
 *  `fogSphereOnTranslucent`, off — the translucent surfaces are fogged by the fog spheres too;
 *  `fogEnabled`, on — any fog at all, the analytic one, the volume and the atmosphere's haze over
 *  the surfaces included;
 *  `fogReadsAtmosphere`, on — the atmosphere's sky and its sun on the ground add to the fog's
 *  colour and lobe;
 *  `fogMatchesVolume`, off — the fog's colour, its lobe's phase and its albedo are the volume's;
 *  `fogOrthoHeightAdjustment`, on — an orthographic view measures the fog from the height its own
 *  position gives, not from its eye;
 *  `fogReadsSkyLight`, off — the project switch of the sky light lighting the height fog: only with
 *  it on does the fog's `skyLightScattering` (`../scene/core/fogHeight.ts`) read the sky light's
 *  cube;
 *  `fogOwnComposite`, `auto` — whether the fog is drawn into textures of its own and laid over the
 *  image by a last pass: `auto` when the scene's fog asks for the screen-space scattering
 *  (`SceneHeightFog.screenSpaceScattering`) and the setting below is on, `off` never, `on` always;
 *  `fogScatterInScreenSpace`, on — the screen-space scattering of the fog is allowed; off, the fog
 *  that asks for it is drawn plainly;
 *  `fogScatterInScreenSpaceMaxLuminance`, 10 — the most luminance a texel holds when the
 *  scattering blurs it, above 0 (held to 0.1 or more), so the blur does not saturate on the sun's disc;
 *  `fogScatterInScreenSpaceTemporal`, on — the blur chain's second level is the first level filtered in
 *  time (a history of its own, the camera's motion from the depth, the history held to the box of the
 *  pixel and its neighbours) instead of a box of it, so the blurred fog does not flicker; off, the box;
 *  `fogScatterInScreenSpaceTemporalWeight`, 0.04 — the weight of the new image in that filter, in 0…1:
 *  low values blur and ghost, high ones leave the jitter showing.
 *  The fog module (`world.modules`, `fog`, on by default) is a switch over the volume's and the
 *  fog spheres' settings, never in their place: off, no volume is built and no fog sphere is drawn whatever they say, the height fog's own settings acting as before, and every
 *  setting stays as written; on, they decide. */
export const VOLUMETRIC_FOG_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** The quality of the fog's volume, which fixes its grid: off draws none (the analytic fog
     *  alone); low cells of 16 pixels, 64 slices deep, 4 lighting samples where a cell has no
     *  history; high, the default, 8 pixels, 128 slices, 4 samples; ultra 4 pixels, 128 slices, 16
     *  samples. Takes one of 'off', 'low', 'high', 'ultra', true or false. @defaultValue "high" */
    volumetricFogQuality: choice(
      'volumetricFogQuality',
      DEFAULT_VOLUMETRIC_FOG_LEVEL,
      VOLUMETRIC_FOG_LEVELS,
    ),
    /** How a surface reads the fog's volume: trilinear, one read; bicubic, a cubic B-spline across
     *  the screen from four reads; tricubic, across the depth too from eight. Takes one of
     *  'trilinear', 'bicubic', 'tricubic'. @defaultValue "tricubic" */
    volumetricFogReadFilter: choice('volumetricFogReadFilter', 'tricubic', VOLUMETRIC_FOG_FILTERS),
    /** Whether the fog's volume of the image before is blended into this one, so that the samples
     *  of many images average: smoother, at the cost of some lag on a light that moves.
     *  @defaultValue true */
    volumetricFogUsesHistory: flag('volumetricFogUsesHistory', true),
    /** Whether each image's lighting samples sit at another place in the cell (a low-discrepancy
     *  sequence), so that the blend over images averages them; effective with
     *  volumetricFogUsesHistory. @defaultValue true */
    volumetricFogMovesSamples: flag('volumetricFogMovesSamples', true),
    /** The share of the previous volume kept in each cell: the nearer 1, the smoother and the
     *  slower to follow. @defaultValue 0.9 */
    volumetricFogHistoryShare: number('volumetricFogHistoryShare', 0.9, ANY_NUMBER),
    /** How the slices are spread along the depth of the fog's volume: the smaller, the more of them
     *  lie near the eye; a negative number puts them nearer the far end. Takes a finite number but
     *  0, which the slices divide by. @defaultValue 32 */
    volumetricFogSliceSpread: nonZero(
      'volumetricFogSliceSpread',
      32,
      'a finite number but 0, which the slices divide by',
    ),
    /** Whether the light the fog emits by itself is read: its glow (heightFog.volumetric.glow of
     *  the sky module) and the emissive light of the objects voxelised into it (material.volume).
     *  @defaultValue true */
    volumetricFogGlow: flag('volumetricFogGlow', true),
    /** Whether a cell wholly behind the surfaces of its pixels is left unlit, which spares its
     *  lighting and keeps what stands behind a wall out of the history. @defaultValue true */
    volumetricFogSkipHidden: flag('volumetricFogSkipHidden', true),
    /** Scale of the cell's size added to the distance a local light's inverse-square falloff is
     *  taken at, against the spike near the light; the added distance is at least one centimetre.
     *  @defaultValue 1 */
    volumetricFogLampSoftening: number('volumetricFogLampSoftening', 1, ANY_NUMBER),
    /** A random offset, in cells, added to each lighting sample, 0 none; effective with
     *  volumetricFogMovesSamples. @defaultValue 0 */
    volumetricFogSampleScatter: number('volumetricFogSampleScatter', 0, ANY_NUMBER),
    /** Cells: how far a cell's sample is moved out of the depth buffer along the depth, so that a
     *  cell on a surface does not light itself with what stands behind it; any negative number, not
     *  at all. @defaultValue 0.5 */
    volumetricFogSurfaceLift: number('volumetricFogSurfaceLift', 0.5, ANY_NUMBER),
    /** Cells: how far behind the depth buffer a sample is still brought forward
     *  (volumetricFogSurfaceLift); only the cells the surface cuts are moved at 1. @defaultValue
     *  1 */
    volumetricFogLiftRange: number('volumetricFogLiftRange', 1, ANY_NUMBER),
    /** The slices of an object voxelised into the fog (a mesh or a fog volume with a volume
     *  material) that make one pass, at least 1; the passes only divide the slices, the sum is the
     *  same. Takes a whole number of at least 1. @defaultValue 8 */
    volumetricFogVoxelizationSlicesPerPass: count('volumetricFogVoxelizationSlicesPerPass', 8, 1),
    /** From 0, the one pass of each voxelised object that is kept, to see where the passes lie (a
     *  pass is volumetricFogVoxelizationSlicesPerPass slices from the nearest one the object
     *  reaches); -1 keeps them all. Takes a whole number of at least -1. @defaultValue -1 */
    volumetricFogVoxelizationShowOnlyPass: integer('volumetricFogVoxelizationShowOnlyPass', -1, [
      -1,
      Number.MAX_SAFE_INTEGER,
    ]),
    /** Where above 0, the edge of a spot's cone and of a rectangle's plane fade over this many
     *  cells of the fog's volume, so that they flicker less; 1 is a good start. @defaultValue 0 */
    volumetricFogEdgeFade: number('volumetricFogEdgeFade', 0, ANY_NUMBER),
    /** A random offset, in cells (of 4 to 16 pixels), of the point a surface reads the fog's volume
     *  at, so that the cells' pixelisation does not show; 0, the default, none. @defaultValue 0 */
    volumetricFogReadJitter: number('volumetricFogReadJitter', 0, ANY_NUMBER),
    /** Whether a point, spot or rectangle light whose shadow darkens the fog (shadowsFog) reads its
     *  shadow map in the volume, so that a shaft of it stops at what blocks it; on by default.
     *  @defaultValue true */
    volumetricFogLocalShadows: flag('volumetricFogLocalShadows', true),
    /** Whether a rectangle light that names a picture (sourceTexture) tints its light in the fog's
     *  volume by the picture's colour where the ray from the cell meets its face, at the level the
     *  rectangle's solid angle asks; off by default, where the rectangle lights the volume with its
     *  plain colour. @defaultValue false */
    volumetricFogAreaLightTexture: flag('volumetricFogAreaLightTexture', false),
    /** Whether the sun and the local lights that cast their shadow by rays (the view's
     *  rayTracedShadows or the light's castRayTracedShadow) are shadowed in the fog's volume by a
     *  ray from each cell's first sample through the scene's triangles, toward the light, instead
     *  of by their shadow maps; off by default. @defaultValue false */
    volumetricFogTracedLightInjection: flag('volumetricFogTracedLightInjection', false),
    /** The project switch of the fog spheres, decided when the world opens (a write after it is
     *  refused by name, the value left as it was): on by default. false, no program holds any of
     *  the fog spheres' code and no pass, buffer or block is made for them: they can still be
     *  declared (addFogSphere) but are never drawn. @defaultValue true */
    fogSphereSupport: atOpen(flag('fogSphereSupport', true)),
    /** Whether the fog spheres of the scene (addFogSphere) are drawn: spheres of fog whose density
     *  thins out radially and with height, lit by the sun and the sky light, over the scene's fog;
     *  on by default. @defaultValue true */
    fogSpheres: flag('fogSpheres', true),
    /** Whether the fog spheres are voxelised into the fog's volume where the scene's fog has one,
     *  the analytic law then drawing only what lies past the volume's far end; on by default.
     *  @defaultValue true */
    fogSphereInVolume: flag('fogSphereInVolume', true),
    /** The most extinction, per metre, a fog sphere gives a cell of the fog's volume: the density
     *  at the bottom of its height law can grow so large that the volume's history leaks; 1 by
     *  default, 0 or more. @defaultValue 1 */
    fogSphereMaxVolumeDensity: number('fogSphereMaxVolumeDensity', 1, ANY_NUMBER),
    /** The distance from the eye, in metres, before which no fog sphere shows, whatever its own
     *  start distance; 10 by default, used from 0.1 up (a value below is raised to 0.1).
     *  @defaultValue 10 */
    fogSphereStartDistance: number('fogSphereStartDistance', 10, ANY_NUMBER),
    /** The most fog spheres a view draws, the farthest and the lowest in priority dropped; 32 by
     *  default, held to 1 to 256. Takes a whole number of at least 0. @defaultValue 32 */
    fogSphereMaxCount: count('fogSphereMaxCount', 32, 0),
    /** The side, in pixels, of the tiles of the screen the fog spheres are culled by: each tile
     *  keeps the list of the volumes over it, and a pixel or a cell of the fog walks the list of
     *  its tile alone; 128 by default, held to 8 to 512; the lists are made for the tile grid the
     *  view cuts, and only while a view draws a volume. Takes a whole number of at least 0.
     *  @defaultValue 128 */
    fogSphereTileSize: count('fogSphereTileSize', 128, 0),
    /** Whether a tile's list drops a fog sphere that lies wholly behind the surfaces the depth
     *  pyramid holds over the volume's footprint, so that no pixel walks a volume it cannot show;
     *  on by default. @defaultValue true */
    fogSphereUsesDepthPyramid: flag('fogSphereUsesDepthPyramid', true),
    /** Whether the translucent surfaces are fogged by the fog spheres too; off by default, they are
     *  fogged by the scene's fog alone. @defaultValue false */
    fogSphereOnTranslucent: flag('fogSphereOnTranslucent', false),
    /** Whether any fog is drawn: the height fog, its volume and the atmosphere's haze over the
     *  surfaces. false draws the scene as if it had none. @defaultValue true */
    fogEnabled: flag('fogEnabled', true),
    /** Whether the atmosphere's light adds to the fog: its sky to the fog's colour, its sun on the
     *  ground and its second light to the fog's lobe. false leaves the fog its own colour and lobe,
     *  the lobe then not divided by 4π. @defaultValue true */
    fogReadsAtmosphere: flag('fogReadsAtmosphere', true),
    /** Whether the fog is made to match the volume (heightFog.volumetric of the sky module): its
     *  colour is the volume's glow, its lobe the volume's phase function — from the sun alone, from
     *  the start — and its light times the volume's particle colour; the glow is then read in the
     *  engines' own unit, 10 000 times what it reads as otherwise, and follows the density of the
     *  medium. @defaultValue false */
    fogMatchesVolume: flag('fogMatchesVolume', false),
    /** Whether an orthographic view measures the fog from the height its position gives, not from
     *  its eye: the eye of such a view lies where the box begins, which is not where the air is.
     *  @defaultValue true */
    fogOrthoHeightAdjustment: flag('fogOrthoHeightAdjustment', true),
    /** The project switch of the sky light lighting the height fog, off by default: with it on, a
     *  fog whose skyLightScattering has a strength above 0 takes the sky light's cube as the colour
     *  of its in-scattering, in the views that have sky lighting. @defaultValue false */
    fogReadsSkyLight: flag('fogReadsSkyLight', false),
    /** Whether the fog is drawn into textures of its own and laid over the image by a last pass:
     *  auto, the default, when the scene's fog asks for the screen-space scattering
     *  (heightFog.screenSpaceScattering) and fogScatterInScreenSpace is on; off never; on always,
     *  the fog then drawn without the blur. Takes one of 'auto', 'off', 'on'. @defaultValue
     *  "auto" */
    fogOwnComposite: choice('fogOwnComposite', 'auto', FOG_OWN_COMPOSITE),
    /** Whether the screen-space scattering of the fog is allowed, on by default: the fog is blurred
     *  in the plane of the screen, with the part of the lit image its scene-colour amount names, to
     *  stand for its multiple scattering. @defaultValue true */
    fogScatterInScreenSpace: flag('fogScatterInScreenSpace', true),
    /** The most luminance a texel holds when the screen-space scattering blurs it, 10 by default,
     *  held to 0.1 or more: it keeps the blur from saturating on the sun's disc or other very
     *  bright pixels. Takes a finite number above 0. @defaultValue 10 */
    fogScatterInScreenSpaceMaxLuminance: positive('fogScatterInScreenSpaceMaxLuminance', 10),
    /** Whether the second level of the screen-space scattering's blur chain is filtered in time, on
     *  by default: it is then the first level run through a temporal filter with a history of its
     *  own (the camera's motion read from the depth, the history held to the colours around the
     *  pixel), instead of a box average of it, which removes the flicker of the blurred fog.
     *  @defaultValue true */
    fogScatterInScreenSpaceTemporal: flag('fogScatterInScreenSpaceTemporal', true),
    /** The weight of the new image in the temporal filter of the screen-space scattering, 0.04 by
     *  default, from 0 to 1: low values blur and ghost, high values leave the jitter showing. Takes
     *  a number from 0 to 1. @defaultValue 0.04 */
    fogScatterInScreenSpaceTemporalWeight: number(
      'fogScatterInScreenSpaceTemporalWeight',
      0.04,
      [0, 1],
    ),
  }))()
/** The field of one setting of the volume. */
export type VolumetricFogField = keyof typeof VOLUMETRIC_FOG_RULES
/** The volume's settings as a host writes them, by their fields: each its value, or nothing for its
 *  default. */
export type VolumetricFogOptions = SettingOptions<typeof VOLUMETRIC_FOG_RULES>
/** The volume's settings with every field set: the defaults for those a host leaves out. */
export type VolumetricFogValues = SettingValues<typeof VOLUMETRIC_FOG_RULES>

/** The least a fog sphere's global start distance is held to, metres: 10 centimetres. */
const FOG_SPHERE_LEAST_START_DISTANCE = 0.1
/** The most fog spheres a view may draw: a volume's index is kept in a byte. */
export const FOG_SPHERE_MOST_VOLUMES = 256
/** The side of a fog spheres' culling tile, pixels, held between the least and the most. */
const FOG_SPHERE_TILE_PIXELS = { least: 8, most: 512 } as const

/** The fog spheres' settings held to their ranges (`fogSphereLimits`). */
export interface FogSphereLimits {
  startDistance: number
  maxVolumeDensity: number
  maxCount: number
  tileSize: number
}

/** The fog spheres' settings as the frame holds them to their ranges, which the settings take
 *  as any number, the way the engines that fixed them clamp what they read: the start distance from
 *  `FOG_SPHERE_LEAST_START_DISTANCE`, the density cap from 0, the count to 1…`FOG_SPHERE_MOST_VOLUMES`, the
 *  tile's side to `FOG_SPHERE_TILE_PIXELS`. Written into `out` where one is given (an image allocates
 *  none), else into a new object. */
export function fogSphereLimits<T extends Partial<FogSphereLimits> = object>(
  values: Pick<
    VolumetricFogValues,
    | 'fogSphereStartDistance'
    | 'fogSphereMaxVolumeDensity'
    | 'fogSphereMaxCount'
    | 'fogSphereTileSize'
  >,
  out: T = {} as T,
): T & FogSphereLimits {
  const held = out as T & FogSphereLimits
  held.startDistance = Math.max(FOG_SPHERE_LEAST_START_DISTANCE, values.fogSphereStartDistance)
  held.maxVolumeDensity = Math.max(0, values.fogSphereMaxVolumeDensity)
  held.maxCount = clamp(values.fogSphereMaxCount, 1, FOG_SPHERE_MOST_VOLUMES)
  held.tileSize = clamp(
    values.fogSphereTileSize,
    FOG_SPHERE_TILE_PIXELS.least,
    FOG_SPHERE_TILE_PIXELS.most,
  )
  return held
}

/** What each quality level below the top writes of the quality level: no volume at `smooth` and
 *  `balanced`, the low level at `fine`; `max` writes nothing, the default level
 *  (`runtime/qualityLevels.ts`); `cinematic` the finest, whose grid is the fifth row's: cells of 4
 *  pixels, 128 slices, 16 samples. */
export const VOLUMETRIC_FOG_PRESET_LEVELS = {
  smooth: { volumetricFogQuality: 'off' },
  balanced: { volumetricFogQuality: 'off' },
  fine: { volumetricFogQuality: 'low' },
  cinematic: { volumetricFogQuality: 'ultra' },
} as const satisfies Record<string, { volumetricFogQuality: VolumetricFogLevel }>
