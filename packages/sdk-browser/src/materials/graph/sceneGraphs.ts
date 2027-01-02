import { wearing } from '../../modules/lightPatterns/engine.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** What a store with none gives. */
const NONE: readonly never[] = []

/**
 * Every graph the scene of `rt` wears, whatever domain draws it: its surfaces', its decals', the
 * objects' voxelised into its fog, its density volumes', its post-process materials' and the
 * light patterns' its lights wear. What the session's preparation waits for the material graph's
 * compiler for before its first frame asks any program (`graphsArriving`,
 * `../../frame/prepare/preparePages.ts`): its first image wears every one of them.
 */
export function* sceneGraphs(rt: WebgpuPagesRuntime) {
  const { context } = rt
  for (const page of rt.setup.allPages) yield page.material.graph
  // The surfaces the scene declares that no page wears yet (`EngineContext.declared`, #1677).
  for (const { surface } of context.declared?.surfaces ?? NONE) yield surface.graph
  for (const decal of context.sceneDecals?.values ?? NONE) yield decal.graph
  for (const object of context.sceneVolumes?.values ?? NONE) yield object.graph
  for (const volume of context.sceneDensityVolumes?.values ?? NONE) yield volume.graph
  for (const { material } of context.effects?.blendables.entries ?? NONE) yield material.graph
  for (const { material } of wearing(rt)) yield material.graph
}
