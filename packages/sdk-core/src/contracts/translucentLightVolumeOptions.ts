import {
  atLeast,
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/** The number of the outer cascade: the volume holds two (`../../../sdk-browser/src/lighting/translucency/layout.ts`). */
const TRANSLUCENCY_CASCADE_LAST = 1

/**
 * The run-time settings of the translucent light volume (`packages/sdk-browser/src/lighting/translucency/`):
 * a field of the direct light around the camera, in two nested cascades of cells, that the
 * see-through surfaces whose material says so (`Material.translucencyLighting`: `'volume'`,
 * `'volumetric'`, `'volumetricNonDirectional'`) read in place of lighting each pixel by every light. Each
 * image the lights are injected into the cells — the sun and every local light, each by its own
 * shadow map read at the cell —, the cells are blended with the image before where asked, then blurred, and
 * the surfaces read them by trilinear fetches; a surface past the outer cascade reads the sun's light unshadowed and no
 * local light's. Run-time settings, as `./settingRules.ts` says. The reference's switch for the
 * sun's legacy cascaded shadow in the injection has no setting: the engine has the paged shadow
 * maps alone, which the injection always reads.
 *
 * Each cascade is a cube of `translucentLightVolumeDim` cells a side that follows the camera: the inner one holds the
 * view out to `translucentLightVolumeInnerDistance` metres, the outer one the stretch from there to
 * `translucentLightVolumeOuterDistance`. Their centres are snapped to a whole number of cells, so the light does not
 * crawl as the camera moves; a cascade's size follows a field of view of 45 degrees and a square view, unless
 * `translucentLightVolumeAdaptToPerspective` takes the camera's own (at least `translucentLightVolumeMinFov` degrees, rounded
 * up to a multiple of `translucentLightVolumeFovSnap`, which makes the volume jump in steps as the field animates).
 *
 * The quality presets write the cells' count and the blur (`TRANSLUCENT_LIGHT_VOLUME_PRESET_LEVELS`): the two
 * coarsest presets use fewer cells and no blur.
 *
 * The translucent light volume module (`world.modules`, `translucentLightVolume`, on by default) is a switch over
 * `translucentLightVolume`, never in its place: off, no volume is made whatever the settings say — the image
 * is the one `translucentLightVolume: false` draws —, and every setting stays as written; on, they decide.
 */

/** The volume's run-time settings by field, each with the reference's default:
 *  `translucentLightVolume`, on — the volume is made at all; off, every surface that reads it reads black;
 *  `translucentLightVolumeDim`, 64 — the cells a side of a cascade, 4 to 2048, held to the device's 3D texture limit;
 *  `translucentLightVolumeInnerDistance`, 15 — the metres from the camera the inner cascade ends at;
 *  `translucentLightVolumeOuterDistance`, 50 — the metres from the camera the outer cascade ends at;
 *  `translucentLightVolumeBlur`, on — the spatial filter: each cell is the mean of eight trilinear reads round it;
 *  `translucentLightVolumeTemporal`, off — each cell is blended with the same point of the volume of the image
 *  before, ahead of the spatial filter, which then blurs the blended volume;
 *  `translucentLightVolumeHistoryWeight`, 0.9 — the share of that history kept, 0 to 1;
 *  `translucentLightVolumePositionOffsetRadius`, 0 — cells, the radius of a noise that moves the point a
 *  surface reads the volume at, a pixel at a time, against the cells' squares; 0 none;
 *  `translucentLightVolumeAdaptToPerspective`, off — the cascades follow the camera's field of view and aspect;
 *  `translucentLightVolumeMinFov`, 45 — degrees, the least field of view they follow;
 *  `translucentLightVolumeFovSnap`, 10 — degrees, the field is rounded up to a multiple of it;
 *  `translucentLightVolumeMarkVoxels`, off — the cells the see-through surfaces read are marked in a pass of their own before the volume
 *  is made, and only those (and the corners round them) are lit and filtered; the others hold nothing;
 *  `translucentLightVolumeVisualize`, off — a sphere is drawn over the image at the centre of every cell, lit by the volume's light as a surface facing it would read it;
 *  `translucentLightVolumeVisualizeRadiusScale`, 2 — centimetres, the radius of those spheres, times one more than the cascade's number;
 *  `translucentLightVolumeVisualizeCascadeIndex`, -1 — the one cascade (0 or 1) the spheres are drawn for, -1 both;
 *  `translucentLightVolumeDebug`, off — the boxes of the two cascades, those of the marked cells, and a table of their sizes and of the cells in view and marked written over the image;
 *  `translucentLightVolumeDebugFreezePosition`, off — the cascades stay where the image before left them, whatever the camera does. */
export const TRANSLUCENT_LIGHT_VOLUME_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the translucent light volume is made, each image: two nested cubes of cells
     *  around the camera into which every light is injected, the sun and the local lights each by
     *  its own shadow map read at the cell. true by default. @defaultValue true */
    translucentLightVolume: flag('translucentLightVolume', true),
    /** Cells a side of each of the two cascades, a whole number from 4 to 2048, held to what the 3D
     *  textures of the device hold; 64 by default (24 at smooth and 32 at balanced). Takes a whole
     *  number from 4 to 2048. @defaultValue 64 */
    translucentLightVolumeDim: integer('translucentLightVolumeDim', 64, [4, 2048]),
    /** Metres from the camera at which the inner cascade ends, from 0; 15 by default. Takes a
     *  finite number of at least 0. @defaultValue 15 */
    translucentLightVolumeInnerDistance: nonNegative('translucentLightVolumeInnerDistance', 15),
    /** Metres from the camera at which the outer cascade ends, from 0; 50 by default. Takes a
     *  finite number of at least 0. @defaultValue 50 */
    translucentLightVolumeOuterDistance: nonNegative('translucentLightVolumeOuterDistance', 50),
    /** Whether each cell is the mean of eight trilinear reads of the light round it, which hides
     *  the cells; true by default (false at smooth and balanced). @defaultValue true */
    translucentLightVolumeBlur: flag('translucentLightVolumeBlur', true),
    /** Whether each cell is blended with the same point of the volume of the image before, the
     *  share translucentLightVolumeHistoryWeight, before the spatial blur; false by default.
     *  @defaultValue false */
    translucentLightVolumeTemporal: flag('translucentLightVolumeTemporal', false),
    /** Share of the image before kept in each cell when translucentLightVolumeTemporal is on, from 0 to
     *  1; 0.9 by default. Takes a number from 0 to 1. @defaultValue 0.9 */
    translucentLightVolumeHistoryWeight: number('translucentLightVolumeHistoryWeight', 0.9, [0, 1]),
    /** Cells, from 0; 0 by default. Takes a finite number of at least 0. @defaultValue 0 */
    translucentLightVolumePositionOffsetRadius: nonNegative(
      'translucentLightVolumePositionOffsetRadius',
      0,
    ),
    /** Whether the cascades are sized by the camera's own field of view and aspect, not a field of
     *  45 degrees and a square view; false by default, so that zooming does not change the light.
     *  @defaultValue false */
    translucentLightVolumeAdaptToPerspective: flag('translucentLightVolumeAdaptToPerspective', false),
    /** Degrees, from 0; 45 by default. Takes a number of at least 0. @defaultValue 45 */
    translucentLightVolumeMinFov: number('translucentLightVolumeMinFov', 45, atLeast(0)),
    /** Degrees, above 0; 10 by default. Takes a number of at least 0.001. @defaultValue 10 */
    translucentLightVolumeFovSnap: number('translucentLightVolumeFovSnap', 10, atLeast(0.001)),
    /** Whether the cells of the translucent light volume that the see-through surfaces read are
     *  marked first, and only those are lit and filtered; false by default. @defaultValue false */
    translucentLightVolumeMarkVoxels: flag('translucentLightVolumeMarkVoxels', false),
    /** Whether a sphere is drawn over the image at the centre of every cell of the translucent
     *  light volume, in the light a surface facing outward from it would read there (the cell's
     *  two bands of harmonics times the sphere's normal); false by default. @defaultValue false */
    translucentLightVolumeVisualize: flag('translucentLightVolumeVisualize', false),
    /** Centimetres, from 0; 2 by default. Takes a finite number of at least 0. @defaultValue 2 */
    translucentLightVolumeVisualizeRadiusScale: nonNegative(
      'translucentLightVolumeVisualizeRadiusScale',
      2,
    ),
    /** The one cascade whose cells translucentLightVolumeVisualize draws, 0 (inner) or 1 (outer); -1,
     *  the default, draws both. Takes a whole number from -1 to 1. @defaultValue -1 */
    translucentLightVolumeVisualizeCascadeIndex: integer(
      'translucentLightVolumeVisualizeCascadeIndex',
      -1,
      [-1, TRANSLUCENCY_CASCADE_LAST],
    ),
    /** Whether the translucent light volume is described over the image: the box of each
     *  cascade (inner green, outer yellow), the box of every cell the surfaces marked
     *  (translucentLightVolumeMarkVoxels) in the same colours, and a table of each cascade's size, the
     *  cells of it that the camera sees and the cells marked, as counts and shares of the cells
     *  (read back a few images late); false by default. @defaultValue false */
    translucentLightVolumeDebug: flag('translucentLightVolumeDebug', false),
    /** Whether the two cascades stay where the image before left them, whatever the camera does, so
     *  the volume can be looked at from outside; false by default. @defaultValue false */
    translucentLightVolumeDebugFreezePosition: flag('translucentLightVolumeDebugFreezePosition', false),
  }))()
/** The field of one setting of the volume. */
export type TranslucentLightVolumeField = keyof typeof TRANSLUCENT_LIGHT_VOLUME_RULES
/** The volume's settings as a host writes them, by their fields: each its value, or nothing for its
 *  default. */
export type TranslucentLightVolumeOptions = SettingOptions<typeof TRANSLUCENT_LIGHT_VOLUME_RULES>
/** The volume's settings with every field set. */
export type TranslucentLightVolumeValues = SettingValues<typeof TRANSLUCENT_LIGHT_VOLUME_RULES>

/** What each quality preset below the top writes: the reference's effects levels 0 and 1 hold 24 and 32
 *  cells a side and no blur; the levels above, and `cinematic`, write nothing (`runtime/qualityLevels.ts`). */
export const TRANSLUCENT_LIGHT_VOLUME_PRESET_LEVELS = {
  smooth: { translucentLightVolumeDim: 24, translucentLightVolumeBlur: false },
  balanced: { translucentLightVolumeDim: 32, translucentLightVolumeBlur: false },
  fine: {},
  cinematic: {},
} as const satisfies Record<string, Partial<TranslucentLightVolumeValues>>
