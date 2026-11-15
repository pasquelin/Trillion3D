import type { KnownName } from '../../../sdk-core/src/runtime/byName.ts'
import type { StreamingGrid } from './partitionFamily.ts'

/** A partitioned model's grid's live fields by name (`Fields.partitionGrid`): its own members, as
 *  their declarations type and say them (`world.partition()`, `grids`). Its compiled shape — its
 *  rank, level, cell size and priority — is read only, none of them. */
export type PartitionGridFields = Pick<StreamingGrid, 'loadingRange'>
/** A field of a grid a form names (`PartitionGridFields`). */
export type PartitionGridField = keyof PartitionGridFields
/** The value a partitioned model's grid's field `N` holds (`PartitionGridFields`); any of its
 *  fields' values where the name is read at run time. */
export type PartitionGridFieldValue<N extends string> = N extends PartitionGridField
  ? PartitionGridFields[N]
  : PartitionGridFields[PartitionGridField]
/** What a partitioned model's grid's field `N` takes, `null` its default again; a value read at
 *  run time, checked there, where the name is. */
export type PartitionGridFieldInput<N extends string> = N extends PartitionGridField
  ? PartitionGridFields[N] | null
  : unknown

/**
 * A grid's live fields by name (`Fields.partitionGrid`), as a form or a saved file names them: each
 * read and written through its own member, the one `grid.loadingRange = 400` reaches — the same
 * rule, the same refusal, the same frame asked.
 */
export interface PartitionGridByName {
  /**
   * The field `field` of `grid`.
   * @throws TypeError for anything but a grid `WorldPartition.grids` gave, or naming a field a
   *   grid has none of.
   * @example byName.partitionGrid.get(grid, 'loadingRange')
   */
  get<N extends string>(
    grid: StreamingGrid,
    field: KnownName<N, PartitionGridField>,
  ): PartitionGridFieldValue<N>
  /**
   * Writes the field `field` of `grid` at once, through its member; `null` gives it back its
   * compiled value.
   * @throws TypeError for anything but a grid `WorldPartition.grids` gave, naming a field a grid has
   *   none of, or a value its member refuses (a loading range of no metres above 0).
   * @example byName.partitionGrid.set(grid, 'loadingRange', 400)
   */
  set<N extends string>(
    grid: StreamingGrid,
    field: KnownName<N, PartitionGridField>,
    value: PartitionGridFieldInput<N>,
  ): void
}
