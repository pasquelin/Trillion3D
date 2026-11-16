// A world's parts as the world partition module's tests read them: its feed, its frames asked, its
// session and models, and its modules made with the module's life over that feed, as a world makes
// them (`worldParts.ts`).
import type { TestContext } from 'node:test'
import type { PartitionFeed } from '../../geometry/partition/sourceFeed.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import type { WorldParts } from '../../session/world/worldParts.ts'
import { createPartitionLife } from './life/engine.ts'

/** A world holding `models`, its partition module's life over its feed (`createPartitionLife`):
 *  its parts, its feed, the images it asked (`asked.frames`), its page's word on its modules and
 *  their disposal, as the world's own. */
export function partitionWorld(t: TestContext, models: LoadedModel[] = []) {
  const feed: PartitionFeed = { revision: 0 }
  const asked = { frames: 0 }
  const invalidate = () => void asked.frames++
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    worldPartition: createPartitionLife(feed, invalidate, () => false),
  })
  t.after(() => modules.dispose())
  const runtime = { explorer: null, models }
  const parts = { partition: feed, invalidate, runtime, modules } as unknown as WorldParts
  return { parts, feed, asked, modules: modules.page, dispose: () => modules.dispose() }
}
