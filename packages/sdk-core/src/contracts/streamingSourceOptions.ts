import {
  choiceSetting as choice,
  flagSetting as flag,
  prioritySetting,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  rulesOf,
  textSetting as text,
  vectorSetting as vector,
  type SettingValues,
} from './settingRules.ts'
import type { Object3D } from '../world/object/object3d.ts'
import type { LoadPriority } from './loadPriority.ts'

/**
 * A STREAMING SOURCE OF A PAGE'S OWN, BESIDE THE CAMERA: what a streaming source carries — its name, whether it streams, its
 * priority, the state it asks of the cells, the grids it targets and its shapes
 * —, each setting a rule (`./settingRules.ts`) its handle's member and
 * the options of `addSource` are checked by, the one refusal for both, each with its default
 * (`packages/sdk-browser/src/modules/worldGrid/partitionCode.ts`, `packages/sdk-browser/src/geometry/partition/sourceSet.ts`).
 */

/** What a source asks of the cells it reaches: `activated`, loaded and drawn; `loaded`, loaded and
 * kept in memory. */
export type StreamingSourceTarget = 'activated' | 'loaded'

/** A source's own settings: streaming, a normal priority (0 the
 *  highest, 255 the lowest), the cells activated, every grid targeted (`include` of none).
 *  @unpublished name: a page's label for the source, its node's name unless one is given, a member
 *  of its own and no setting a form edits (`PartitionSourceFields`,
 *  `packages/sdk-browser/src/api/sourceByName.ts`). */
export const STREAMING_SOURCE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Its name, for a page's own lists: the node's name unless one is given. @defaultValue "" */
    name: text('name', ''),
    /** Whether it streams. @defaultValue true */
    enabled: flag('enabled', true),
    /** Its load priority, 0 (the highest) to 255 (the lowest); a word of the scale written —
     *  `critical`, `high`, `normal`, `low`, `deferred` (`LOAD_PRIORITY`) — is read as its mark: a
     *  cell several sources wish ranks by the highest of theirs, `critical` before every view band
     *  (ahead, beside, behind within the reach, then past it) and held by the first image wherever
     *  it stands, `deferred` after them all and held by nothing, any other within its band, before
     *  its level and its distance. Takes one of 'critical', 'high', 'normal', 'low', 'deferred', or
     *  a whole number from 0 (the highest) to 255 (the lowest). @defaultValue 128 */
    priority: prioritySetting('priority'),
    /** What it asks of the cells it reaches. Takes one of 'activated', 'loaded'. @defaultValue
     *  "activated" */
    targetState: choice('targetState', 'activated', ['activated', 'loaded']),
    /** How `targetGrids` reads: `include` streams the grids it names, every grid where it names
     *  none; `exclude`, every grid but those. Takes one of 'include', 'exclude'. @defaultValue
     *  "include" */
    targetBehavior: choice('targetBehavior', 'include', ['include', 'exclude']),
  }))()

/** A shape's settings: each grid's own loading range unscaled, a radius
 *  of 100 m otherwise, a whole sphere, at the source, opening along its forward (`-z`). */
export const STREAMING_SHAPE_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether its radius is each grid's loading range times `rangeScale`; `false`, `radius` for
     *  every grid. @defaultValue true */
    useGridRange: flag('useGridRange', true),
    /** The scale of each grid's loading range its radius takes, from 0. Takes a finite number of at
     *  least 0. @defaultValue 1 */
    rangeScale: nonNegative('rangeScale', 1),
    /** Its radius in metres for every grid while it takes no grid's range, from 0. Takes a finite
     *  number of at least 0. @defaultValue 100 */
    radius: nonNegative('radius', 100),
    /** Whether only a sector of it streams, around its axis. @defaultValue false */
    sector: flag('sector', false),
    /** The sector's angle in degrees, 0 to 360. Takes a number from 0 to 360. @defaultValue 360 */
    sectorAngle: number('sectorAngle', 360, [0, 360]),
    /** Its centre in the frame of the source's node, metres. Takes an array of 3 finite numbers.
     *  @defaultValue [0, 0, 0] */
    location: vector('location', [0, 0, 0]),
    /** The way its sector opens in the frame of the source's node: its forward, `-z`, by default.
     *  Takes an array of 3 finite numbers. @defaultValue [0, 0, -1] */
    axis: vector('axis', [0, 0, -1]),
  }))()

/** A shape, every setting resolved. */
export type StreamingSourceShapeValues = SettingValues<typeof STREAMING_SHAPE_RULES>

/**
 * One shape of a source: a sphere — a circle on a grid that lies flat —,
 * or a sector of it, around a point of the source. A source with no shape streams one sphere of
 * each grid's own loading range at its node.
 */
export interface StreamingSourceShape {
  /** Whether its radius is each grid's loading range times `rangeScale`; `false`, `radius` for
   *  every grid. @defaultValue true */
  useGridRange?: boolean
  /** The scale of each grid's loading range its radius takes, from 0. @defaultValue 1 */
  rangeScale?: number
  /** Its radius in metres for every grid while it takes no grid's range, from 0. @defaultValue 100 */
  radius?: number
  /** Whether only a sector of it streams, around its axis. @defaultValue false */
  sector?: boolean
  /** The sector's angle in degrees, 0 to 360. @defaultValue 360 */
  sectorAngle?: number
  /** Its centre in the frame of the source's node, metres. @defaultValue [0, 0, 0] */
  location?: readonly [number, number, number]
  /** The way its sector opens in the frame of the source's node: its forward, `-z`, by default.
   *  @defaultValue [0, 0, -1] */
  axis?: readonly [number, number, number]
}

/**
 * A page's streaming source (`world.partition()`, `addSource`): a node the cells of every
 * partitioned model stream around, as they stream around the camera — a player's avatar, a point a
 * teleport is about to reach. Each setting is its handle's member too, written at run time.
 */
export interface StreamingSourceOptions {
  /** The node it stands at, read at each frame: its world position is the source's location, its
   *  forward (`-z`) the axis its sectors open along and its cells rank by. */
  object: Object3D
  /** Its name, for a page's own lists: the node's name unless one is given. */
  name?: string
  /** Whether it streams. @defaultValue true */
  enabled?: boolean
  /** Its load priority, 0 (the highest) to 255 (the lowest); a word of the scale written —
   *  `critical`, `high`, `normal`, `low`, `deferred` (`LOAD_PRIORITY`) — is read as its mark: a
   *  cell several sources wish ranks by the highest of theirs, `critical` before every view band
   *  (ahead, beside, behind within the reach, then past it) and held by the first image wherever it
   *  stands, `deferred` after them all and held by nothing, any other within its band, before its
   *  level and its distance. Takes one of 'critical', 'high', 'normal', 'low', 'deferred', or a
   *  whole number from 0 (the highest) to 255 (the lowest). @defaultValue 128 */
  priority?: LoadPriority
  /** What it asks of the cells it reaches. Takes one of 'activated', 'loaded'. @defaultValue
   *  "activated" */
  targetState?: StreamingSourceTarget
  /** The grids it streams, by their names (`StreamingGrid.name`, `WorldGrid.grids`), told
   *  apart without regard to case, as `targetBehavior` reads them. @defaultValue [] */
  targetGrids?: readonly string[]
  /** How `targetGrids` reads: `include` streams the grids it names, every grid where it names none;
   *  `exclude`, every grid but those. Takes one of 'include', 'exclude'. @defaultValue "include" */
  targetBehavior?: 'include' | 'exclude'
  /** Its shapes; none, one sphere of each grid's loading range. @defaultValue [] */
  shapes?: readonly StreamingSourceShape[]
}
