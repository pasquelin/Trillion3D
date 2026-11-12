import {
  choiceSetting as choice,
  countSetting as count,
  flagSetting as flag,
  INT32_RANGE,
  integerSetting as integer,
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

/** The view's streaming settings, by the name the partition reads them by, each with the
 *  reference's default: 4 cells loading at once, an angle weight of 0.4, the wider then the higher
 *  priority first, each grid's own range unscaled, a radius of 100 m otherwise, no sector, a whole
 *  turn, no cell kept out by its height, a blocking grid blocking, under a ratio of 0.25, the
 *  HLOD actors on, the cells wished again only once the view moved 4 m or turned 10° (an update
 *  optimisation on, never forced to run; a quantization of 0 compares the exact value), no shape
 *  forced to the ground, no extra radius (metres) nor angle (degrees), the cells wished to
 *  activate, not only to load, the view's priority 128 (normal; 0 the highest, 255 the lowest),
 *  its velocity not added to the axis the cells are sorted along, and no HLOD level forced (-1:
 *  each level shows where its distance puts it; 0 the objects, n the stand-ins of level n,
 *  wherever the view reaches, objects in no HLOD layer within their main grid's range, and none
 *  with the HLOD actors off — `packages/sdk-browser/src/geometry/partition/source.ts`), and the
 *  camera a streaming source, as the reference's player controller is by default
 *  (`bEnableStreamingSource`): off, the cells stream around the page's sources alone
 *  (`packages/sdk-browser/src/geometry/partition/sourceSet.ts`). */
const WORLD_STREAMING_SETTINGS = /* @__PURE__ */ (() =>
  ({
    /** How many cells may load at once, 4 by default; 0 or less lifts the limit. */
    maxLoadingCells: integer('worldStreamingMaxLoadingCells', 4, LOADING_CELLS),
    /** How far a cell's angle off the view's heading counts, 0 to 1; 0 ignores it. */
    angleWeight: number('worldStreamingAngleWeight', 0.4, [0, 1]),
    /** Whether the wider cells load first, by their extent; off, by their level. */
    sortByExtent: flag('worldStreamingSortByExtent', true),
    /** Whether a cell's priority is compared before its distance, on by default. */
    sortByPriority: flag('worldStreamingSortByPriority', true),
    /** Whether a cell's reach is its grid's own range scaled by `rangeScale`, else `radius`. */
    useGridRange: flag('worldStreamingUseGridRange', true),
    /** The factor on a grid's own range when `useGridRange` is on, 1 by default. */
    rangeScale: nonNegative('worldStreamingRangeScale', 1),
    /** The reach of a cell in metres when `useGridRange` is off, 100 by default. */
    radius: nonNegative('worldStreamingRadius', 100),
    /** Whether only the cells inside a sector of `sectorAngle` around the heading load. */
    sector: flag('worldStreamingSector', false),
    /** The width of the sector in degrees, 0 to 360, a whole turn by default. */
    sectorAngle: number('worldStreamingSectorAngle', 360, [0, 360]),
    /** Whether a cell lying beyond the view's reach in height is left out, off by default. */
    zCulling: flag('worldStreamingZCulling', false),
    /** Whether a load waits on a blocking grid whose cells stream slowly, on by default. */
    blockOnSlowStreaming: flag('worldStreamingBlockOnSlowStreaming', true),
    /** The ratio under which a blocking cell is waited on, 0.25 by default. */
    blockOnSlowStreamingRatio: nonNegative('worldStreamingBlockOnSlowStreamingRatio', 0.25),
    /** Whether the HLOD actors load, on by default. */
    hlod: flag('hlodEnabled', true),
    /** Whether a view that has not moved past its quantization skips the wish, on by default. */
    updateOptimization: flag('worldStreamingUpdateOptimization', true),
    /** How far the view's location must move, in metres, before its cells are wished again. */
    locationQuantization: nonNegative('worldStreamingLocationQuantization', 4),
    /** How far the view turns, in degrees, before its cells are wished again; 10 by default. */
    rotationQuantization: nonNegative('worldStreamingRotationQuantization', 10),
    /** Every how many frames the cells are wished even when the view stands still; 0 never. */
    forceUpdateFrames: count('worldStreamingForceUpdateFrameCount', 0, 0),
    /** Whether every shape is forced flat onto the ground, off by default. */
    force2D: flag('worldStreamingForce2D', false),
    /** A radius in metres added to every cell's reach, 0 by default. */
    extraRadius: nonNegative('worldStreamingExtraRadius', 0),
    /** An angle in degrees added to the sector's width, 0 by default. */
    extraAngle: nonNegative('worldStreamingExtraAngle', 0),
    /** `'activated'` shows a loaded cell, `'loaded'` only loads it; activated by default. */
    targetState: choice('worldStreamingTargetState', 'activated', ['activated', 'loaded']),
    /** The view's priority, 0 the highest to 255 the lowest, 128 by default. */
    priority: integer('worldStreamingPriority', 128, [0, 255]),
    /** Whether the view's velocity pushes the cells it sorts ahead of it, off by default. */
    useVelocity: flag('worldStreamingUseVelocity', false),
    /** The HLOD level forced on every object: -1 lets each follow its distance, 0 to 255. */
    forcedLevel: integer('hlodForcedLevel', -1, [-1, 255]),
    /** Whether the camera is a streaming source, on by default; off, the page's sources alone. */
    cameraSource: flag('worldStreamingCameraSource', true),
  }) as const)()
/** How the view streams a partitioned scene's cells, every setting named. */
export type WorldStreaming = SettingValues<typeof WORLD_STREAMING_SETTINGS>
/** Whether the view activates the cells it loads (`worldStreamingTargetState` `'activated'`), else
 *  they are loaded and drawn by nothing: the one question four places ask. */
export const activatesCells = (streaming: Pick<WorldStreaming, 'targetState'>) =>
  streaming.targetState === 'activated'
/** The view's streaming settings as a host writes them, by their fields. */
export type WorldStreamingOptions = SettingOptions<RulesByField<typeof WORLD_STREAMING_SETTINGS>>

/** The HLOD warm-up's settings, by the name the frame reads them by, each with the reference's
 *  default: on, 5 frames, the geometry asked, the textures asked at twice the size covered, 2048
 *  texels at most. */
const HLOD_WARMUP_SETTINGS = /* @__PURE__ */ (() =>
  ({
    enabled: flag('hlodWarmup', true),
    frames: count('hlodWarmupFrames', 5, 0),
    geometry: flag('hlodWarmupGeometry', true),
    textures: flag('hlodWarmupTextures', true),
    textureScale: nonNegative('hlodWarmupTextureScale', 2),
    textureClamp: count('hlodWarmupTextureClamp', 2048, 1),
  }) as const)()
/** The warm-up an HLOD switch waits on, every setting named. */
export type HlodWarmup = SettingValues<typeof HLOD_WARMUP_SETTINGS>
/** The HLOD warm-up's settings as a host writes them, by their fields. */
export type HlodWarmupOptions = SettingOptions<RulesByField<typeof HLOD_WARMUP_SETTINGS>>

/** Each setting's rule by its field (`resolveSetting`): the view's streaming, then the HLOD
 *  warm-up. */
export const WORLD_STREAMING_RULES = /* @__PURE__ */ (() =>
  rulesOf([
    ...Object.values(WORLD_STREAMING_SETTINGS),
    ...Object.values(HLOD_WARMUP_SETTINGS),
  ] as const))()
/** The fields of every setting of this file: the view's streaming, then the HLOD warm-up. */
export type WorldStreamingField = keyof typeof WORLD_STREAMING_RULES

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
