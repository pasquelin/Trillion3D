// A world's parts as its partition reads them (`partitionCode.ts`), for the partition's tests.
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { WorldParts } from '../../session/world/worldParts.ts'
import type { PartitionFeed } from '../../geometry/partition/sourceFeed.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import type { PartitionGrid } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { partitionOf } from './partitionCode.ts'

/** The word of a world whose partition module runs, as its modules say it (`world.modules`). */
const RUNNING = { page: { state: () => ({ enabled: true, by: 'default', parts: {} }) } }

/** The parts of a world as its partition reads them: its feed, its frame asks, its session, its
 *  models and its modules' word — the partition module running. */
export function worldOf(models: LoadedModel[] = []) {
  const feed: PartitionFeed = { revision: 0 }
  const runtime = { explorer: null as object | null, models }
  const counted = { asked: 0 }
  const parts = {
    partition: feed,
    invalidate: () => void counted.asked++,
    runtime,
    modules: RUNNING,
  }
  return { partition: partitionOf(parts as unknown as WorldParts), feed, runtime, counted }
}
export const node = () => new Object3D()

/** A model's main grid, flat, of cells of 64 m over a compiled range of 192 m. */
export const mainGrid = (): PartitionGrid => ({
  ...{ cell: 64, range: 192, priority: 0, level: 0 },
  ...{ blocks: false, files: true, main: true, flat: true },
})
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
