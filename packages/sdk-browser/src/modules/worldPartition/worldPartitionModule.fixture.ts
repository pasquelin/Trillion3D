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
 *  its parts, its feed, the images it asked (`asked.frames`), the models its scene holds (`models`),
 *  its page's word on its modules and their disposal, as the world's own. */
export function partitionWorld(t: TestContext, models: LoadedModel[] = []) {
  const feed: PartitionFeed = { revision: 0 }
  const asked = { frames: 0 }
  const invalidate = () => void asked.frames++
  let disposed = false
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { worldPartition: createPartitionLife(feed, invalidate, () => disposed) },
  })
  t.after(() => modules.dispose())
  // The scene's models as the world holds them: a set (`members.ts`).
  const runtime = { explorer: null, models: new Set(models) }
  const parts = { partition: feed, invalidate, runtime, modules } as unknown as WorldParts
  // Disposed as the world is: its state says so before its modules stop (`worldDisposal`).
  const dispose = () => {
    disposed = true
    modules.dispose()
  }
  return { parts, feed, asked, models: runtime.models, modules: modules.page, dispose }
}
