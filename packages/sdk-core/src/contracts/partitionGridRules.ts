/**
 * `partitionGridOptions.ts` reads a job's grids by them.
 */
import {
  DEFAULT_PARTITION_CELL_SIZE,
  DEFAULT_PARTITION_LOADING_RANGE,
  DEFAULT_PARTITION_PRIORITY,
  MAX_PARTITION_PRIORITY,
} from './compilerAbi.ts'
import { choiceSetting, flagSetting, integerSetting, positiveSetting } from './settingRules.ts'

/** The main grid's settings only the `hashSet` scheme reads: the bounds a cell of its finest
 *  level streams by, whether it lies flat on the ground, each HLOD level's grid, the HLOD layers
 *  that have grids on it, and the grids of their own some of them stream on. */
export const HASH_SET_GRID_SETTINGS = [
  'streamBounds',
  'flat',
  'hlodGrids',
  'hlodLayers',
  'hlodLayerGrids',
] as const
/** The main grid's settings only the `spatialHash` scheme reads: whether each level's cells nest
 *  in the next one's, whether a wished cell pulls in the coarser cells overlapping it, and whether
 *  an object no wider than a finest cell goes to the one under its centre. */
export const SPATIAL_HASH_GRID_SETTINGS = ['nestedLevels', 'pullCoarser', 'smallByCentre'] as const
/** The settings `partitionGrid` may name: every scheme's, then each scheme's own. */
export const PARTITION_GRID_SETTINGS = /* @__PURE__ */ (() =>
  [
    'cellSize',
    'loadingRange',
    'priority',
    'origin',
    'blockOnSlowStreaming',
    ...HASH_SET_GRID_SETTINGS,
    ...SPATIAL_HASH_GRID_SETTINGS,
  ] as const)()
export const DEFAULT_PARTITION_BLOCK_ON_SLOW_STREAMING = false
/** The bounds a cell of a loose grid's finest level streams by (`streamBounds`): the box around
 *  its content, its cell's box — of unbounded height on a flat grid —, or the first clipped to the
 *  second. A coarser level's cell streams by its content whatever it says. */
export const PARTITION_STREAM_BOUNDS = ['content', 'cell', 'clipped'] as const
/** One of `PARTITION_STREAM_BOUNDS`. */
export type PartitionStreamBounds = (typeof PARTITION_STREAM_BOUNDS)[number]
export const DEFAULT_PARTITION_STREAM_BOUNDS = 'clipped' satisfies PartitionStreamBounds
export const DEFAULT_PARTITION_FLAT = true
export const PARTITION_HLOD_GRID_SETTINGS = ['cellSize', 'loadingRange'] as const
/** What a grid of HLOD layers' own may name:
 *  the layers it streams, then a level's grid settings, each its level's grid's when
 *  left out. */
export const PARTITION_HLOD_LAYER_GRID_SETTINGS = /* @__PURE__ */ (() =>
  ['layers', ...PARTITION_HLOD_GRID_SETTINGS] as const)()
export const DEFAULT_PARTITION_NESTED_LEVELS = true
export const DEFAULT_PARTITION_PULL_COARSER = true
export const DEFAULT_PARTITION_SMALL_BY_CENTRE = true

/** The scalar settings of a grid, each a rule (`settingRules.ts`) the reading below asks what it
 *  takes of: `origin`, `hlodGrids`, `hlodLayers` and `hlodLayerGrids` are read by code. */
export const GRID_RULES = /* @__PURE__ */ (() => ({
  cellSize: positiveSetting('cellSize', DEFAULT_PARTITION_CELL_SIZE, 'a number of metres above 0'),
  loadingRange: positiveSetting(
    'loadingRange',
    DEFAULT_PARTITION_LOADING_RANGE,
    'a number of metres above 0',
  ),
  priority: integerSetting('priority', DEFAULT_PARTITION_PRIORITY, [0, MAX_PARTITION_PRIORITY]),
  blockOnSlowStreaming: flagSetting(
    'blockOnSlowStreaming',
    DEFAULT_PARTITION_BLOCK_ON_SLOW_STREAMING,
  ),
  streamBounds: choiceSetting(
    'streamBounds',
    DEFAULT_PARTITION_STREAM_BOUNDS,
    PARTITION_STREAM_BOUNDS,
  ),
  flat: flagSetting('flat', DEFAULT_PARTITION_FLAT),
  nestedLevels: flagSetting('nestedLevels', DEFAULT_PARTITION_NESTED_LEVELS),
  pullCoarser: flagSetting('pullCoarser', DEFAULT_PARTITION_PULL_COARSER),
  smallByCentre: flagSetting('smallByCentre', DEFAULT_PARTITION_SMALL_BY_CENTRE),
}))()
