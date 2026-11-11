import { refusal } from '../../../sdk-core/src/contracts/nameMatch.ts'
import { knownName } from '../../../sdk-core/src/world/fields/fieldWrite.ts'
import type { PartitionGridFields } from './gridByName.ts'

/** The fields of a grid a form names: its live members. */
const FIELDS: readonly (keyof PartitionGridFields)[] = ['loadingRange']

/** `grid` as a grid `WorldPartition.grids` gave, refused by name otherwise. */
function gridOf(grid: unknown): PartitionGridFields {
  if (!(grid as { isStreamingGrid?: boolean } | null)?.isStreamingGrid)
    return refusal('partitionGrid')(`must be a grid world.partition() gave, got ${String(grid)}`)
  return grid as PartitionGridFields
}

/** `Fields.partitionGrid.get`: the field, through its member. */
export const getGrid = (grid: unknown, field: unknown): unknown =>
  gridOf(grid)[knownName(field, FIELDS, 'partitionGrid')]

/** `Fields.partitionGrid.set`: the field written through its member — its rule, its refusal, its
 *  frame asked. */
export function setGrid(grid: unknown, field: unknown, value: unknown) {
  const held = gridOf(grid)
  held[knownName(field, FIELDS, 'partitionGrid')] = value as number
}
