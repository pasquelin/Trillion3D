import { moduleOff } from '../../../../../sdk-core/src/contracts/errorCodes.ts'
import {
  resolveWorldStreaming,
  type WorldStreaming,
  type WorldStreamingOptions,
} from '../../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { PartitionFeed } from '../../../geometry/partition/sourceFeed.ts'
import type { WorldModules } from '../../../session/world/worldModules.ts'
import { liveModuleState } from '../../../session/world/liveModuleState.ts'

/**
 * THE WORLD PARTITION MODULE'S WORD. A call of the page's control of the partition —
 * `world.partition()`, and the calls of its handle that stream: a source added, a grid's loading
 * range written, a listener of the cells, the streaming's completion — reads whether it runs, the
 * world's feed's word its life writes (`PartitionFeed.running`), and is refused while it is off
 * (`refusePartitionOff`), naming who holds it off (`world.modules.state('worldPartition')`).
 * Its part `hlod` is held in the world's feed (`PartitionFeed.hlod`), which every session the world
 * opens reads live, written by the module's life alone (`createPartitionLife`), and read by one
 * reader (`partitionStreaming`): the session's streaming settings as its frames stream by them.
 */

/** Refuses `call` while the world partition module of the world of `parts` is off (`MODULE_OFF`),
 *  naming how the source that holds it off switches it on; nothing while it runs. Whether it runs is
 *  the feed's word its life writes (`PartitionFeed.running`), read allocation-free — a page polls
 *  `isStreamingComplete` at every frame —; the world's modules are asked who holds it off only to
 *  word the refusal — nothing for a world disposed, whose words are gone (`liveModuleState`). */
export function refusePartitionOff(
  call: string,
  { partition, modules }: { partition: Pick<PartitionFeed, 'running'>; modules: Pick<WorldModules, 'page'> },
) {
  if (partition.running !== false) return
  const state = liveModuleState(modules.page, 'worldPartition')
  if (state && !state.enabled) throw moduleOff(call, 'worldPartition', state.by)
}

/** The streaming settings `options` name (`resolveWorldStreaming`, written in `into` when given),
 *  the HLOD actors off where the world's feed `feed` says its module's part `hlod` is off — whatever
 *  `hlodEnabled` says: no HLOD cell held, read or drawn, every cell file streaming on its main grid
 *  alone —; as they are where it runs, or where no world opened the session (no feed). The one
 *  reading of the part, which the session's frames, its first view and the partitions joining it
 *  share. */
export function partitionStreaming(
  options: WorldStreamingOptions,
  feed: Pick<PartitionFeed, 'hlod'> | undefined,
  into?: WorldStreaming,
) {
  const streaming = resolveWorldStreaming(options, into)
  if (feed?.hlod === false) streaming.hlod = false
  return streaming
}
