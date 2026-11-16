// The world's partition as a page names it (`world.partition()`): its handles' types — their code
// a family's (`../modules/worldPartition/partitionCode.ts`) —, a source's options and shapes, and the events of its cells.
export type { WorldPartition, PartitionSource, StreamingGrid } from './partitionFamily.ts'
export type { StreamingCellEvent, StreamingCellState } from '../geometry/partition/cellEvents.ts'
// What a world hands its sessions and what a placement's cells read, reached through its models.
export type { CellRows } from '../geometry/partition/cellDecode.ts'
export type { CellBudget, CellFrameIo, CellPrimeIo } from '../geometry/partition/cellsPrime.ts'
export type {
  CellTold,
  PartitionFeed,
  SourceRecord,
  SourceView,
} from '../geometry/partition/sourceFeed.ts'
export type { PartitionGrid } from '../../../sdk-core/src/scene/core/tablePartition.ts'
export type {
  StreamingSourceOptions,
  StreamingSourceShape,
  StreamingSourceShapeValues,
  StreamingSourceTarget,
} from '../../../sdk-core/src/contracts/streamingSourceOptions.ts'
