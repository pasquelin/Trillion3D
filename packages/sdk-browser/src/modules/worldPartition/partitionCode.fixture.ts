// A world's parts as its partition reads them (`partitionCode.ts`), for the partition's tests.
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { WorldParts } from '../../session/world/worldParts.ts'
import type { PartitionFeed } from '../../geometry/partition/sourceFeed.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { partitionOf } from './partitionCode.ts'

/** The parts of a world as its partition reads them: its feed, its frame asks, its session and its
 *  models. */
export function worldOf(models: LoadedModel[] = []) {
  const feed: PartitionFeed = { revision: 0 }
  const runtime = { explorer: null as object | null, models }
  const counted = { asked: 0 }
  const parts = { partition: feed, invalidate: () => void counted.asked++, runtime }
  return { partition: partitionOf(parts as unknown as WorldParts), feed, runtime, counted }
}
export const node = () => new Object3D()
/** The `TypeError` `run` throws. */
export const refusalOf = (run: () => unknown) => {
  try {
    run()
  } catch (error) {
    assert.ok(error instanceof TypeError, String(error))
    return error.message
  }
  assert.fail('not refused')
}
