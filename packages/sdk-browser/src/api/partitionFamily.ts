import type {
  StreamingSourceOptions,
  StreamingSourceShape,
  StreamingSourceShapeValues,
  StreamingSourceTarget,
} from '../../../sdk-core/src/contracts/streamingSourceOptions.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { LoadPriority } from '../../../sdk-core/src/contracts/loadPriority.ts'
import type { StreamingCellEvent } from '../geometry/partition/cellEvents.ts'
import { families } from '../session/host/families.ts'
import { loadModuleFamily } from '../session/world/liveModuleState.ts'
import { refusePartitionOff } from '../modules/worldGrid/world/engine.ts'
import type { LoadedModel } from '../session/world/models/loadedModel.ts'
import type { WorldParts } from '../session/world/worldParts.ts'

/**
 * A streaming source of the page's own (`WorldGrid.addSource`): the cells of every partitioned
 * model stream around it, beside the camera. Each member is read at the next frame, checked by the
 * rule `addSource` checks it by — the same `TypeError` naming it —; `null` gives it back its
 * default. Its code is the partition family's (`../modules/worldGrid/partitionCode.ts`).
 */
export interface PartitionSource {
  /** Always `true`: tells a source apart from any other object (`Fields.partitionSource`). */
  readonly isPartitionSource: true
  /** The node it stands at (`StreamingSourceOptions.object`). */
  readonly object: Object3D
  /** Its name, for a page's own lists: the node's name unless one is given; `null` gives it
   *  back. */
  get name(): string
  set name(name: string | null)
  /** Whether it streams. @defaultValue true */
  get enabled(): boolean
  set enabled(on: boolean | null)
  /** Its load priority, 0 (the highest) to 255 (the lowest); a word of the scale written —
   *  `critical`, `high`, `normal`, `low`, `deferred` (`LOAD_PRIORITY`) — is read as its mark: a
   *  cell several sources wish ranks by the highest of theirs, `critical` before every view band
   *  (ahead, beside, behind within the reach, then past it) and held by the first image wherever
   *  it stands, `deferred` after them all and held by nothing, any other within its band, before
   *  its level and its distance. @defaultValue 128 */
  get priority(): number
  set priority(priority: LoadPriority | null)
  /** What it asks of the cells it reaches. @defaultValue "activated" */
  get targetState(): StreamingSourceTarget
  set targetState(state: StreamingSourceTarget | null)
  /** How `targetGrids` reads: `include` streams the grids it names, every grid where it names
   *  none; `exclude`, every grid but those. @defaultValue "include" */
  get targetBehavior(): 'include' | 'exclude'
  set targetBehavior(behavior: 'include' | 'exclude' | null)
  /** The grids it streams, by name (`StreamingSourceOptions.targetGrids`). @defaultValue [] */
  get targetGrids(): readonly string[]
  set targetGrids(grids: readonly string[] | null)
  /** Its shapes, each resolved; none, one sphere of each grid's range. @defaultValue [] */
  get shapes(): readonly StreamingSourceShapeValues[]
  set shapes(shapes: readonly StreamingSourceShape[] | null)
}

/**
 * A grid of a partitioned model (`WorldGrid.grids`), as its compile made it, its loading range
 * read and written at run time: the cells of every placement of the model stream by the range it
 * holds from the next frame. Its code is the partition family's (`../modules/worldGrid/partitionCode.ts`).
 */
export interface StreamingGrid {
  /** Always `true`: tells a grid apart from any other object (`Fields.partitionGrid`). */
  readonly isStreamingGrid: true
  /** Its name, what a source targets it by (`targetGrids`), told apart without regard to case: a
   *  main grid's the job's (`partitionGrids`; a first that names none, `MainPartition` under
   *  `hashSet`, `MainGrid` under `spatialHash`); an HLOD grid's, under `hashSet`, its main grid's
   *  and its first layer's (`main:layer`), under `spatialHash` `HLOD<level>_<cell side>m_<loading
   *  range>m`, a fraction of a metre printed. `null` for a model compiled before grids were named:
   *  no source's list names it. */
  readonly name: string | null
  /** Its rank among the model's grids: the main grids first, in the order the job lists them
   *  (`partitionGrids`), then the HLOD grids. */
  readonly rank: number
  /** Whether objects stream on it: a main grid. */
  readonly main: boolean
  /** The HLOD level of the actors it streams, 0 for a main grid. */
  readonly level: number
  /** Its finest cell's side, metres. */
  readonly cellSize: number
  /** The priority its cells load by, the lower the sooner. */
  readonly priority: number
  /** Metres from a source within which its cells load, above 0, checked as the compile's
   *  `loadingRange` is (`partitionGrid`, the same `TypeError`); `null` gives it back the compiled
   *  one, its value until one is written. Read at the next frame by every placement of the model. */
  get loadingRange(): number
  set loadingRange(range: number | null)
}

/**
 * A world's partition (`world.partition()`): what a game gets over the partitioned models a world
 * draws — streaming sources beside the camera, each grid's loading range at run time, each cell's
 * state changes, and whether the streaming is complete. The camera stays a source while
 * `worldStreamingCameraSource` is on; off, the cells stream around
 * the page's sources alone. It is the world grid module's (`world.modules`, `'worldGrid'`, on by
 * default): switched off, its sources, its grids' ranges and its cells' listeners are let go — the
 * camera streams the cells by the compiled ranges, as for a page that never asked —, and
 * `addSource`, `grids`, a grid's `loadingRange` moved, `isStreamingComplete` and `onCell` are
 * refused (`MODULE_OFF`) until it is back on; back on, nothing comes back by itself: the page adds
 * its sources again.
 */
export interface WorldGrid {
  /**
   * Adds a streaming source: the cells of every partitioned model stream around its node from the
   * next frame — a cell is wished while any source wishes it —, its node read at each frame the
   * world draws. A write of a member that changes nothing asks nothing.
   * @throws TypeError naming an option it takes none of, or a value out of what one takes.
   * @example const avatarSource = partition.addSource({ object: avatar, priority: 'high' })
   */
  addSource(options: StreamingSourceOptions): PartitionSource
  /** Removes `source`, its cells streamed no more by it from the next frame; whether it was one of
   *  this world's. */
  removeSource(source: PartitionSource): boolean
  /** The sources added, in order. */
  readonly sources: readonly PartitionSource[]
  /**
   * The grids of `model`'s partition, the main grids first, each with its loading range read and
   * written at run time (`StreamingGrid.loadingRange`); none for a model compiled without one.
   * @throws TypeError for anything but a model `scene.load` gave.
   * @example partition.grids(city)[0].loadingRange = 400
   */
  grids(model: LoadedModel): readonly StreamingGrid[]
  /**
   * Whether the session that draws streamed what `sources` wish — every source, the camera's among
   * them, when none are given —, as its last frame left it: every cell they reach in the state
   * they ask (shown, or placed where they ask only to load), no page of the cell index waiting
   * within their reach. A source added, written or moved off since waits for a frame; one disabled
   * or not this world's waits for nothing. With `worldStreamingLocationQuantization` 0, a camera
   * moved at each tick before the call is never complete until it stands. With no session drawing,
   * false while a partitioned model waits for one.
   * @example if (partition.isStreamingComplete([avatarSource])) teleport(avatar)
   */
  isStreamingComplete(sources?: readonly PartitionSource[]): boolean
  /**
   * Hears each cell of a partitioned model loaded, shown, hidden or let go
   * (`StreamingCellEvent`): first, at once, every cell another listener heard loaded and not let go
   * — and shown where it is —, then each change from the next frame; returns its remover. Nothing
   * is compared while no listener hears.
   * @example const stop = partition.onCell(({ model, state, grid, coordinates }) => log(state, grid, coordinates))
   */
  onCell(listener: (event: StreamingCellEvent<LoadedModel>) => void): () => void
}

/** The partition of the world of `parts`, its family loaded once (`../modules/worldGrid/partitionCode.ts`):
 *  refused while the world's partition module is off or the world disposed (`MODULE_OFF`), before
 *  the family is asked — an off module fetches nothing — and again once it arrived, the module
 *  switched off or the world disposed meanwhile (`loadModuleFamily`). */
export async function worldGrid(parts: WorldParts): Promise<WorldGrid> {
  const refuse = () => refusePartitionOff('world.partition()', parts)
  return (await loadModuleFamily(families.partition, refuse)).partitionOf(parts)
}
