import {
  choiceSetting as choice,
  countSetting as count,
  flagSetting as flag,
  INT32_RANGE,
  integerSetting as integer,
  prioritySetting,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  resolveSettingsInto,
  rulesOf,
  type RulesByField,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/**
 * The run-time settings of a partitioned scene's streaming: how the view, the scene's default
 * streaming source, wishes the cells of each grid and the order they load in, whether a load
 * blocks on slow streaming and whether the HLOD actors load (`WORLD_STREAMING_SETTINGS`,
 * `packages/sdk-browser/src/geometry/partition/source.ts`, `slowStreaming.ts` beside it), how far
 * the view must move before the cells are wished again (`streamingUpdate.ts` beside it), and the
 * warm-up a switch that draws an HLOD actor waits on (`HLOD_WARMUP_SETTINGS`,
 * `packages/sdk-browser/src/frame/prepare/hlodWarm.ts`). Run-time settings, as `./settingRules.ts`
 * says.
 */

/** How many cells may load at once: a whole number a 32-bit counter holds; 0 or less lifts the
 *  limit, every cell wished starting at once. */
const LOADING_CELLS: readonly [number, number] = INT32_RANGE

/** The rules of the view's streaming and of the HLOD warm-up, by field, each with its
 *  default. The view's streaming: 4 cells loading at once, an angle weight of 0.4, the wider then
 *  the higher priority first, each grid's own range unscaled, a radius of 100 m otherwise, no sector, a whole
 *  turn, no cell kept out by its height, a blocking grid blocking, under a ratio of 0.25, the
 *  HLOD actors on, the cells wished again only once the view moved 4 m or turned 10° (an update
 *  optimisation on, never forced to run; a quantization of 0 compares the exact value), no shape
 *  forced to the ground, no extra radius (metres) nor angle (degrees), the cells wished to
 *  activate, not only to load, the view's priority 128 (normal; 0 the highest, 255 the lowest),
 *  its velocity not added to the axis the cells are sorted along, and no HLOD level forced (-1:
 *  each level shows where its distance puts it; 0 the objects, n the stand-ins of level n,
 *  wherever the view reaches, objects in no HLOD layer within their main grid's range, and none
 *  with the HLOD actors off — `packages/sdk-browser/src/geometry/partition/source.ts`), and the
 *  camera a streaming source by default: off, the cells stream around the page's sources alone
 *  (`packages/sdk-browser/src/geometry/partition/sourceSet.ts`).
 *  The HLOD warm-up: on, 5 frames, the geometry asked, the textures asked at twice the size
 *  covered, 2048 texels at most. */
export const WORLD_STREAMING_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Cells of a partitioned scene that may load at once once the first image is shown; the next
     *  in load order starts as one ends. Takes a whole number from -2147483648 to 2147483647.
     *  @defaultValue 4 */
    worldStreamingMaxLoadingCells: integer('worldStreamingMaxLoadingCells', 4, LOADING_CELLS),
    /** How much the angle between the view's heading and a cell weighs in its turn to load, from 0
     *  (none) to 1. Takes a number from 0 to 1. @defaultValue 0.4 */
    worldStreamingAngleWeight: number('worldStreamingAngleWeight', 0.4, [0, 1]),
    /** Whether the wider cells load first by their half side; false, by their level on their grid.
     *  @defaultValue true */
    worldStreamingSortByExtent: flag('worldStreamingSortByExtent', true),
    /** Whether a cell's grid priority (the main grid's, an HLOD grid's 100 plus its level) ranks it
     *  before its distance; false, after. @defaultValue true */
    worldStreamingSortByPriority: flag('worldStreamingSortByPriority', true),
    /** Whether the view's streaming circle takes each grid's own loading range, times
     *  worldStreamingRangeScale; false, worldStreamingRadius for every grid. @defaultValue true */
    worldStreamingUseGridRange: flag('worldStreamingUseGridRange', true),
    /** Scale of each grid's loading range the view's streaming circle takes, while it takes the
     *  grids' ranges. Takes a finite number of at least 0. @defaultValue 1 */
    worldStreamingRangeScale: nonNegative('worldStreamingRangeScale', 1),
    /** Radius in metres of the view's streaming circle for every grid, while it takes no grid's
     *  range. Takes a finite number of at least 0. @defaultValue 100 */
    worldStreamingRadius: nonNegative('worldStreamingRadius', 100),
    /** Whether only a sector of the view's streaming circle around its heading streams cells.
     *  @defaultValue false */
    worldStreamingSector: flag('worldStreamingSector', false),
    /** Angle in degrees of that sector. Takes a number from 0 to 360. @defaultValue 360 */
    worldStreamingSectorAngle: number('worldStreamingSectorAngle', 360, [0, 360]),
    /** Whether a cell of a square grid (partitionScheme spatialHash) is wished only while its
     *  content's height range meets the view's eye height within the radius; false, height keeps no
     *  such cell out. @defaultValue false */
    worldStreamingZCulling: flag('worldStreamingZCulling', false),
    /** Whether a grid compiled with blockOnSlowStreaming blocks: once the first image is shown, a
     *  cell of it wished and not yet shown near the eye (its ratio under
     *  worldStreamingBlockOnSlowStreamingRatio) holds the images back till it shows, only such
     *  cells loading meanwhile, no HLOD cell nor warm-up among them. false, no grid blocks.
     *  @defaultValue true */
    worldStreamingBlockOnSlowStreaming: flag('worldStreamingBlockOnSlowStreaming', true),
    /** Ratio under which a cell of a blocking grid not yet shown blocks: on a square grid, its
     *  content's distance from the eye less its half side, over the grid's loading range; on a
     *  loose grid, the distance to the bounds it streams by over the view's radius for the grid.
     *  Takes a finite number of at least 0. @defaultValue 0.25 */
    worldStreamingBlockOnSlowStreamingRatio: nonNegative(
      'worldStreamingBlockOnSlowStreamingRatio',
      0.25,
    ),
    /** Whether the HLOD actors load and draw; false, no HLOD cell is held, none draws its actor,
     *  and the main grid's cells draw alone. @defaultValue true */
    hlodEnabled: flag('hlodEnabled', true),
    /** Whether the cells the view wishes are worked out again only once its position or heading
     *  moved enough (worldStreamingLocationQuantization, worldStreamingRotationQuantization), at
     *  once while a cell wished is still loading or not yet shown or the initial load runs; false,
     *  at every frame. @defaultValue true */
    worldStreamingUpdateOptimization: flag('worldStreamingUpdateOptimization', true),
    /** Metres: the squares the view's position is cut into on the ground, and in height on a grid
     *  that streams in 3D, to tell whether it moved enough for the cells to be wished again; 0, its
     *  exact position. Takes a finite number of at least 0. @defaultValue 4 */
    worldStreamingLocationQuantization: nonNegative('worldStreamingLocationQuantization', 4),
    /** Degrees: the steps the view's yaw is cut into, and its pitch on a grid that streams in 3D,
     *  to tell whether it turned enough for the cells to be wished again; 0, its exact angle. Takes
     *  a finite number of at least 0. @defaultValue 10 */
    worldStreamingRotationQuantization: nonNegative('worldStreamingRotationQuantization', 10),
    /** Frames: every that many frames the cells the view wishes are worked out again whatever the
     *  view did (worldStreamingUpdateOptimization); 0, never forced. Takes a whole number of at
     *  least 0. @defaultValue 0 */
    worldStreamingForceUpdateFrameCount: count('worldStreamingForceUpdateFrameCount', 0, 0),
    /** Whether a loose grid (partitionScheme hashSet) that streams in 3D wishes its cells by their
     *  footprint on the ground, the view's height ignored, as a flat grid does; no effect on a flat
     *  or a square grid. @defaultValue false */
    worldStreamingForce2D: flag('worldStreamingForce2D', false),
    /** Metres added to the radius of the view's streaming circle (a sphere on a grid that streams
     *  in 3D). Takes a finite number of at least 0. @defaultValue 0 */
    worldStreamingExtraRadius: nonNegative('worldStreamingExtraRadius', 0),
    /** Degrees added to the angle of the view's sector (worldStreamingSector), a whole turn at
     *  most. Takes a finite number of at least 0. @defaultValue 0 */
    worldStreamingExtraAngle: nonNegative('worldStreamingExtraAngle', 0),
    /** What the view asks of the cells it reaches: activated, to load and draw them; loaded, to
     *  load them and keep them placed in memory without activating them: no cell file, HLOD 0 actor
     *  nor HLOD actor a cell holds draws, none of the rows a scene compiled without HLOD places
     *  either, and none holds the images back. Takes one of 'activated', 'loaded'. @defaultValue
     *  "activated" */
    worldStreamingTargetState: choice('worldStreamingTargetState', 'activated', [
      'activated',
      'loaded',
    ]),
    /** The view's load priority as a streaming source, a whole number from 0 (the highest) to 255
     *  (the lowest), or a word of the scale read as its mark (critical 0, high 64, normal 128, low
     *  192, deferred 255), 128 by default: a cell wished by several sources ranks by the highest of
     *  their priorities: critical before every view band (ahead, beside, behind within the reach,
     *  then past it) and held by the first image wherever it stands, deferred after them all and
     *  held by nothing, any other within its band, before its level and its distance. Takes one of
     *  'critical', 'high', 'normal', 'low', 'deferred', or a whole number from 0 (the highest) to
     *  255 (the lowest). @defaultValue 128 */
    worldStreamingPriority: prioritySetting('worldStreamingPriority'),
    /** Whether the view's average velocity — over its last frames, none after a jump of more than
     *  100 m or an idle of more than 5 s — is added to the axis a loose grid's cells are sorted
     *  along: a cell ahead of where the view is going loads before one ahead of where it looks;
     *  false by default. @defaultValue false */
    worldStreamingUseVelocity: flag('worldStreamingUseVelocity', false),
    /** An HLOD level shown wherever the view reaches, whatever the distance, from the next frame:
     *  -1 (the default) for each level where its distance puts it, 0 for the objects themselves (no
     *  stand-in above HLOD 0, the objects drawn wherever an HLOD 0 actor would be), n for the
     *  stand-ins of level n (the finer levels and the objects wished nowhere). Takes a whole number
     *  from -1 to 255. @defaultValue -1 */
    hlodForcedLevel: integer('hlodForcedLevel', -1, [-1, 255]),
    /** Whether the camera is a streaming source: true, the cells within each grid's range of the
     *  view load; false, the cells stream around the page's own sources alone (world.partition(),
     *  addSource) — none at all while it adds none —, and so do a terrain's components.
     *  @defaultValue true */
    worldStreamingCameraSource: flag('worldStreamingCameraSource', true),
    /** Whether a switch that draws an HLOD actor whose layer asks a warm-up (every builder but
     *  instanced) waits on it: its geometry, and its textures at the size it covers on screen,
     *  asked for hlodWarmupFrames frames in a row. @defaultValue true */
    hlodWarmup: flag('hlodWarmup', true),
    /** Frames in a row an HLOD warm-up lasts; 0, none. Takes a whole number of at least 0.
     *  @defaultValue 5 */
    hlodWarmupFrames: count('hlodWarmupFrames', 5, 0),
    /** Whether an HLOD warm-up asks the actor's geometry: the pages of its first 16 bundles past
     *  its root page, ahead of the views' requests. @defaultValue true */
    hlodWarmupGeometry: flag('hlodWarmupGeometry', true),
    /** Whether an HLOD warm-up asks the actor's textures. @defaultValue true */
    hlodWarmupTextures: flag('hlodWarmupTextures', true),
    /** Scale of the size an HLOD actor covers on screen its textures are asked at during its
     *  warm-up. Takes a finite number of at least 0. @defaultValue 2 */
    hlodWarmupTextureScale: nonNegative('hlodWarmupTextureScale', 2),
    /** Most texels an HLOD warm-up asks along a texture's side. Takes a whole number of at least 1.
     *  @defaultValue 2048 */
    hlodWarmupTextureClamp: count('hlodWarmupTextureClamp', 2048, 1),
  }))()
/** The fields of every setting of this file: the view's streaming, then the HLOD warm-up. */
export type WorldStreamingField = keyof typeof WORLD_STREAMING_RULES

/** The view's streaming rules, by the name the partition reads them by. */
const WORLD_STREAMING_SETTINGS = /* @__PURE__ */ (() =>
  ({
    /** Cells of a partitioned scene that may load at once once the first image is shown; the next
     *  in load order starts as one ends. Takes a whole number from -2147483648 to 2147483647.
     *  @defaultValue 4 */
    maxLoadingCells: WORLD_STREAMING_RULES.worldStreamingMaxLoadingCells,
    /** How much the angle between the view's heading and a cell weighs in its turn to load, from 0
     *  (none) to 1. Takes a number from 0 to 1. @defaultValue 0.4 */
    angleWeight: WORLD_STREAMING_RULES.worldStreamingAngleWeight,
    /** Whether the wider cells load first by their half side; false, by their level on their grid.
     *  @defaultValue true */
    sortByExtent: WORLD_STREAMING_RULES.worldStreamingSortByExtent,
    /** Whether a cell's grid priority (the main grid's, an HLOD grid's 100 plus its level) ranks it
     *  before its distance; false, after. @defaultValue true */
    sortByPriority: WORLD_STREAMING_RULES.worldStreamingSortByPriority,
    /** Whether the view's streaming circle takes each grid's own loading range, times
     *  worldStreamingRangeScale; false, worldStreamingRadius for every grid. @defaultValue true */
    useGridRange: WORLD_STREAMING_RULES.worldStreamingUseGridRange,
    /** Scale of each grid's loading range the view's streaming circle takes, while it takes the
     *  grids' ranges. Takes a finite number of at least 0. @defaultValue 1 */
    rangeScale: WORLD_STREAMING_RULES.worldStreamingRangeScale,
    /** Radius in metres of the view's streaming circle for every grid, while it takes no grid's
     *  range. Takes a finite number of at least 0. @defaultValue 100 */
    radius: WORLD_STREAMING_RULES.worldStreamingRadius,
    /** Whether only a sector of the view's streaming circle around its heading streams cells.
     *  @defaultValue false */
    sector: WORLD_STREAMING_RULES.worldStreamingSector,
    /** Angle in degrees of that sector. Takes a number from 0 to 360. @defaultValue 360 */
    sectorAngle: WORLD_STREAMING_RULES.worldStreamingSectorAngle,
    /** Whether a cell of a square grid (partitionScheme spatialHash) is wished only while its
     *  content's height range meets the view's eye height within the radius; false, height keeps no
     *  such cell out. @defaultValue false */
    zCulling: WORLD_STREAMING_RULES.worldStreamingZCulling,
    /** Whether a grid compiled with blockOnSlowStreaming blocks: once the first image is shown, a
     *  cell of it wished and not yet shown near the eye (its ratio under
     *  worldStreamingBlockOnSlowStreamingRatio) holds the images back till it shows, only such
     *  cells loading meanwhile, no HLOD cell nor warm-up among them. false, no grid blocks.
     *  @defaultValue true */
    blockOnSlowStreaming: WORLD_STREAMING_RULES.worldStreamingBlockOnSlowStreaming,
    /** Ratio under which a cell of a blocking grid not yet shown blocks: on a square grid, its
     *  content's distance from the eye less its half side, over the grid's loading range; on a
     *  loose grid, the distance to the bounds it streams by over the view's radius for the grid.
     *  Takes a finite number of at least 0. @defaultValue 0.25 */
    blockOnSlowStreamingRatio: WORLD_STREAMING_RULES.worldStreamingBlockOnSlowStreamingRatio,
    /** Whether the HLOD actors load and draw; false, no HLOD cell is held, none draws its actor,
     *  and the main grid's cells draw alone. @defaultValue true */
    hlod: WORLD_STREAMING_RULES.hlodEnabled,
    /** Whether the cells the view wishes are worked out again only once its position or heading
     *  moved enough (worldStreamingLocationQuantization, worldStreamingRotationQuantization), at
     *  once while a cell wished is still loading or not yet shown or the initial load runs; false,
     *  at every frame. @defaultValue true */
    updateOptimization: WORLD_STREAMING_RULES.worldStreamingUpdateOptimization,
    /** Metres: the squares the view's position is cut into on the ground, and in height on a grid
     *  that streams in 3D, to tell whether it moved enough for the cells to be wished again; 0, its
     *  exact position. Takes a finite number of at least 0. @defaultValue 4 */
    locationQuantization: WORLD_STREAMING_RULES.worldStreamingLocationQuantization,
    /** Degrees: the steps the view's yaw is cut into, and its pitch on a grid that streams in 3D,
     *  to tell whether it turned enough for the cells to be wished again; 0, its exact angle. Takes
     *  a finite number of at least 0. @defaultValue 10 */
    rotationQuantization: WORLD_STREAMING_RULES.worldStreamingRotationQuantization,
    /** Frames: every that many frames the cells the view wishes are worked out again whatever the
     *  view did (worldStreamingUpdateOptimization); 0, never forced. Takes a whole number of at
     *  least 0. @defaultValue 0 */
    forceUpdateFrames: WORLD_STREAMING_RULES.worldStreamingForceUpdateFrameCount,
    /** Whether a loose grid (partitionScheme hashSet) that streams in 3D wishes its cells by their
     *  footprint on the ground, the view's height ignored, as a flat grid does; no effect on a flat
     *  or a square grid. @defaultValue false */
    force2D: WORLD_STREAMING_RULES.worldStreamingForce2D,
    /** Metres added to the radius of the view's streaming circle (a sphere on a grid that streams
     *  in 3D). Takes a finite number of at least 0. @defaultValue 0 */
    extraRadius: WORLD_STREAMING_RULES.worldStreamingExtraRadius,
    /** Degrees added to the angle of the view's sector (worldStreamingSector), a whole turn at
     *  most. Takes a finite number of at least 0. @defaultValue 0 */
    extraAngle: WORLD_STREAMING_RULES.worldStreamingExtraAngle,
    /** What the view asks of the cells it reaches: activated, to load and draw them; loaded, to
     *  load them and keep them placed in memory without activating them: no cell file, HLOD 0 actor
     *  nor HLOD actor a cell holds draws, none of the rows a scene compiled without HLOD places
     *  either, and none holds the images back. Takes one of 'activated', 'loaded'. @defaultValue
     *  "activated" */
    targetState: WORLD_STREAMING_RULES.worldStreamingTargetState,
    /** The view's load priority as a streaming source, a whole number from 0 (the highest) to 255
     *  (the lowest), or a word of the scale read as its mark (critical 0, high 64, normal 128, low
     *  192, deferred 255), 128 by default: a cell wished by several sources ranks by the highest of
     *  their priorities: critical before every view band (ahead, beside, behind within the reach,
     *  then past it) and held by the first image wherever it stands, deferred after them all and
     *  held by nothing, any other within its band, before its level and its distance. Takes one of
     *  'critical', 'high', 'normal', 'low', 'deferred', or a whole number from 0 (the highest) to
     *  255 (the lowest). @defaultValue 128 */
    priority: WORLD_STREAMING_RULES.worldStreamingPriority,
    /** Whether the view's average velocity — over its last frames, none after a jump of more than
     *  100 m or an idle of more than 5 s — is added to the axis a loose grid's cells are sorted
     *  along: a cell ahead of where the view is going loads before one ahead of where it looks;
     *  false by default. @defaultValue false */
    useVelocity: WORLD_STREAMING_RULES.worldStreamingUseVelocity,
    /** An HLOD level shown wherever the view reaches, whatever the distance, from the next frame:
     *  -1 (the default) for each level where its distance puts it, 0 for the objects themselves (no
     *  stand-in above HLOD 0, the objects drawn wherever an HLOD 0 actor would be), n for the
     *  stand-ins of level n (the finer levels and the objects wished nowhere). Takes a whole number
     *  from -1 to 255. @defaultValue -1 */
    forcedLevel: WORLD_STREAMING_RULES.hlodForcedLevel,
    /** Whether the camera is a streaming source: true, the cells within each grid's range of the
     *  view load; false, the cells stream around the page's own sources alone (world.partition(),
     *  addSource) — none at all while it adds none —, and so do a terrain's components.
     *  @defaultValue true */
    cameraSource: WORLD_STREAMING_RULES.worldStreamingCameraSource,
  }) as const)()
/** How the view streams a partitioned scene's cells, every setting named. */
export type WorldStreaming = SettingValues<typeof WORLD_STREAMING_SETTINGS>
/** Whether the view activates the cells it loads (`worldStreamingTargetState` `'activated'`), else
 *  they are loaded and drawn by nothing: the one question four places ask. */
export const activatesCells = (streaming: Pick<WorldStreaming, 'targetState'>) =>
  streaming.targetState === 'activated'
/** The view's streaming settings as a host writes them, by their fields. */
export type WorldStreamingOptions = SettingOptions<RulesByField<typeof WORLD_STREAMING_SETTINGS>>

/** The HLOD warm-up's rules, by the name the frame reads them by. */
const HLOD_WARMUP_SETTINGS = /* @__PURE__ */ (() =>
  ({
    /** Whether a switch that draws an HLOD actor whose layer asks a warm-up (every builder but
     *  instanced) waits on it: its geometry, and its textures at the size it covers on screen,
     *  asked for hlodWarmupFrames frames in a row. @defaultValue true */
    enabled: WORLD_STREAMING_RULES.hlodWarmup,
    /** Frames in a row an HLOD warm-up lasts; 0, none. Takes a whole number of at least 0.
     *  @defaultValue 5 */
    frames: WORLD_STREAMING_RULES.hlodWarmupFrames,
    /** Whether an HLOD warm-up asks the actor's geometry: the pages of its first 16 bundles past
     *  its root page, ahead of the views' requests. @defaultValue true */
    geometry: WORLD_STREAMING_RULES.hlodWarmupGeometry,
    /** Whether an HLOD warm-up asks the actor's textures. @defaultValue true */
    textures: WORLD_STREAMING_RULES.hlodWarmupTextures,
    /** Scale of the size an HLOD actor covers on screen its textures are asked at during its
     *  warm-up. Takes a finite number of at least 0. @defaultValue 2 */
    textureScale: WORLD_STREAMING_RULES.hlodWarmupTextureScale,
    /** Most texels an HLOD warm-up asks along a texture's side. Takes a whole number of at least 1.
     *  @defaultValue 2048 */
    textureClamp: WORLD_STREAMING_RULES.hlodWarmupTextureClamp,
  }) as const)()
/** The warm-up an HLOD switch waits on, every setting named. */
export type HlodWarmup = SettingValues<typeof HLOD_WARMUP_SETTINGS>
/** The HLOD warm-up's settings as a host writes them, by their fields. */
export type HlodWarmupOptions = SettingOptions<RulesByField<typeof HLOD_WARMUP_SETTINGS>>

/**
 * The view's streaming `options` name (`WORLD_STREAMING_SETTINGS`), every setting its default
 * when left out, written in `into` when given: a frame's reading reuses one object.
 * @throws TypeError naming the field and the values it takes when one is out of them.
 */
export const resolveWorldStreaming = (
  options: WorldStreamingOptions = {},
  into = {} as WorldStreaming,
): WorldStreaming => resolveSettingsInto(WORLD_STREAMING_SETTINGS, options, into)

/**
 * The HLOD warm-up `options` name (`HLOD_WARMUP_SETTINGS`), every setting its default when left
 * out, written in `into` when given.
 * @throws TypeError naming the field and the values it takes when one is out of them.
 */
export const resolveHlodWarmup = (
  options: HlodWarmupOptions = {},
  into = {} as HlodWarmup,
): HlodWarmup => resolveSettingsInto(HLOD_WARMUP_SETTINGS, options, into)
