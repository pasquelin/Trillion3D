import type { KnownName } from '../../../sdk-core/src/runtime/byName.ts'
import type { PartitionSource } from './partitionFamily.ts'

/** A page's streaming source's settings by name (`Fields.partitionSource`): its own members, as
 *  their declarations type and say them, one each of the rules that shape its streaming
 *  (`STREAMING_SOURCE_RULES`) — what the LLM kit publishes
 *  (`OBJECT_DEFAULTS_SCHEMA.fields.PartitionSourceFields`). Its name, a page's label its node
 *  names by default, its node, its grids and its shapes are its own members' alone. */
export type PartitionSourceFields = Pick<
  PartitionSource,
  'enabled' | 'priority' | 'targetState' | 'targetBehavior'
>
/** A field of a source a form names (`PartitionSourceFields`). */
export type PartitionSourceField = keyof PartitionSourceFields
/** The value a streaming source's field `N` holds (`PartitionSourceFields`); any of its fields'
 *  values where the name is read at run time. */
export type PartitionSourceFieldValue<N extends string> = N extends PartitionSourceField
  ? PartitionSourceFields[N]
  : PartitionSourceFields[PartitionSourceField]
/** What a streaming source's field `N` takes, `null` its default again; a value read at run time,
 *  checked there, where the name is. */
export type PartitionSourceFieldInput<N extends string> = N extends PartitionSourceField
  ? PartitionSourceFields[N] | null
  : unknown

/**
 * A page's streaming source's settings by name (`Fields.partitionSource`), as a form or a saved
 * file names them: each read and written through its own member, the one `source.priority = 64`
 * reaches — the same rule, the same refusal, the same frame asked.
 */
export interface PartitionSourceByName {
  /**
   * The field `field` of `source`.
   * @throws TypeError for anything but a source `WorldPartition.addSource` gave, or naming a field
   *   a source has none of.
   * @example byName.partitionSource.get(source, 'priority')
   */
  get<N extends string>(
    source: PartitionSource,
    field: KnownName<N, PartitionSourceField>,
  ): PartitionSourceFieldValue<N>
  /**
   * Writes the field `field` of `source` at once, through its member; `null` gives it back its
   * default.
   * @throws TypeError for anything but a source `WorldPartition.addSource` gave, naming a field a
   *   source has none of, or a value its rule refuses.
   * @example byName.partitionSource.set(source, 'targetState', 'loaded')
   */
  set<N extends string>(
    source: PartitionSource,
    field: KnownName<N, PartitionSourceField>,
    value: PartitionSourceFieldInput<N>,
  ): void
}
