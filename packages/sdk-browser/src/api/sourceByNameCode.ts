import { refusal } from '../../../sdk-core/src/contracts/nameMatch.ts'
import { STREAMING_SOURCE_RULES } from '../../../sdk-core/src/contracts/streamingSourceOptions.ts'
import { knownName } from '../../../sdk-core/src/world/fields/fieldWrite.ts'
import type { PartitionSourceFields } from './sourceByName.ts'

/** The fields of a source a form names: one each of its rules but its name, a page's label. */
const FIELDS = Object.keys(STREAMING_SOURCE_RULES).filter(
  (field) => field !== 'name',
) as (keyof PartitionSourceFields)[]

/** `source` as a source `WorldPartition.addSource` gave, refused by name otherwise. */
function sourceOf(source: unknown): Record<string, unknown> {
  if (!(source as { isPartitionSource?: boolean } | null)?.isPartitionSource)
    return refusal('partitionSource')(
      `must be a source world.partition().addSource gave, got ${String(source)}`,
    )
  return source as Record<string, unknown>
}

/** `Fields.partitionSource.get`: the field, through its member. */
export const getSource = (source: unknown, field: unknown): unknown =>
  sourceOf(source)[knownName(field, FIELDS, 'partitionSource')]

/** `Fields.partitionSource.set`: the field written through its member — its rule, its refusal, its
 *  frame asked. */
export function setSource(source: unknown, field: unknown, value: unknown) {
  const held = sourceOf(source)
  held[knownName(field, FIELDS, 'partitionSource')] = value
}
