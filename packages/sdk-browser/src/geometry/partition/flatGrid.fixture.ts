import type { PartitionGrid } from '../../../../sdk-core/src/scene/core/tablePartition.ts'

/** A model's main grid of cell files, flat, its level 0: cells of `cell` metres over a compiled
 *  `range`, blocking the loads within it where `blocks`. */
export const flatMainGrid = (cell: number, range: number, blocks = false): PartitionGrid => ({
  ...{ cell, range, priority: 0, level: 0, blocks },
  ...{ files: true, main: true, flat: true },
})
