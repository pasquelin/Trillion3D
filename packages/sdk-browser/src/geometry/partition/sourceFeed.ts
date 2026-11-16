/**
 * WHAT A WORLD HANDS ITS SESSIONS OF ITS STREAMING SOURCES AND LISTENERS (`PartitionFeed`): one
 * object a world holds from its making (`session/world/worldParts.ts`), empty until a page asks its
 * partition (`world.partition()`, `modules/worldPartition/partitionCode.ts`), which fills it; every session the world
 * opens reads it at each frame (`scene/drive/partitionFrame.ts`). Types alone: the core holds the
 * empty object, never the code that fills or reads it.
 */
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type {
  StreamingSourceShapeValues,
  StreamingSourceTarget,
} from '../../../../sdk-core/src/contracts/streamingSourceOptions.ts'
import type { StreamingCellEvent } from './cellEvents.ts'

/** A source as a frame reads it, the page's `StreamingSource` handle: the node it stands at, and
 *  its settings as they stand, each checked as it was written. */
export type SourceRecord = {
  /** The node the source stands at. */
  readonly object: Object3D
  /** Whether the source is switched on. */
  readonly enabled: boolean
  /** Its priority, from 0 the highest to 255 the lowest. */
  readonly priority: number
  /** What it asks of the cells it reaches: `activated` or `loaded`. */
  readonly targetState: StreamingSourceTarget
  /** The names of the grids it targets, without regard to case. */
  readonly targetGrids: readonly string[]
  /** `include` streams the grids `targetGrids` names, `exclude` every grid but those. */
  readonly targetBehavior: 'include' | 'exclude'
  /** Its shapes, each resolved; none for one sphere of each grid's loading range. */
  readonly shapes: readonly StreamingSourceShapeValues[]
}

/** A cell event as a frame tells it: the event, and the partition placement whose cell it is — the
 *  world names the model from it. */
export type CellTold = (event: Omit<StreamingCellEvent, 'model'>, placement: object) => void

/** Where the camera stands now in the world, where it looks, unit, and its up, unit — where a view
 *  looking straight down heads —: what a query of the streaming's completion tests the camera's
 *  moves since the frame by. */
export type SourceView = {
  /** Where the camera stands, in the world. */
  eye: ArrayLike<number>
  /** The direction the camera looks in, of unit length. */
  axis: ArrayLike<number>
  /** The camera's up direction, of unit length, when the view has one. */
  up?: ArrayLike<number>
}

/**
 * What a world hands its sessions (`MeasuredWorldOptions.partition`): the page's sources and what
 * hears the cells, filled by the world's partition (`world.partition()`) — absent members cost a
 * frame nothing —, the world partition module's word on the HLOD actors, and the word the session
 * that draws gives back.
 */
export type PartitionFeed = {
  /** The page's sources, in the order they were added; none before the first. */
  sources?: readonly SourceRecord[]
  /** Moves at every write that changes what the sources wish — a source added or removed, one of
   *  its settings written — and at every grid's loading range written: each partition wishes its
   *  cells again at its next frame. */
  revision: number
  /** Told each cell's state change while a listener hears them; absent while none does. */
  tell?: CellTold
  /** Whether the session that draws streamed what `sources` wish — every source the frames read,
   *  the camera among them, when none are given —, set by its frames (`partitionFrame.ts`);
   *  `undefined` once that session is gone. */
  complete?: (sources?: readonly SourceRecord[]) => boolean | undefined
  /** What the session that draws told of its cells said again to `tell` alone, set by its frames;
   *  nothing once that session is gone. */
  replay?: (tell: CellTold) => void
  /** The world partition module's word on the HLOD actors (its part `hlod`), written by its life
   *  alone (`createPartitionLife`) and read by its one reader (`partitionStreaming`): `false`, no
   *  HLOD cell is held, read or drawn whatever `hlodEnabled` says; absent or `true`, the setting
   *  decides. */
  hlod?: boolean
  /** Whether the world partition module runs, written by its life alone (`createPartitionLife`)
   *  and read by the refusal of the page's calls on it (`refusePartitionOff`), allocation-free:
   *  `false`, the module is off; absent or `true`, it runs. */
  running?: boolean
}
