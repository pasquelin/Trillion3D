import { lightFunctionMaterialOf } from '../../../../sdk-core/src/world/material/lightFunctionMaterial.ts'
import { lightsWearing } from '../../modules/lightFunctions/plan.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** What a store with none gives. */
const NONE: readonly never[] = []

/**
 * Every graph the scene of `rt` wears, whatever domain draws it: its surfaces', its decals', the
 * objects' voxelised into its fog, its heterogeneous volumes', its post-process materials' and the
 * light functions' its lights wear. What the session's preparation waits for the material graph's
 * compiler for before its first frame asks any program (`graphsArriving`,
 * `../../frame/prepare/preparePages.ts`): its first image wears every one of them.
 */
export function* sceneGraphs(rt: WebgpuPagesRuntime) {
  const { context } = rt
  for (const page of rt.setup.allPages) yield page.material.graph
  for (const decal of context.sceneDecals?.values ?? NONE) yield decal.graph
  for (const object of context.sceneVolumes?.values ?? NONE) yield object.graph
  for (const volume of context.sceneHeterogeneousVolumes?.values ?? NONE) yield volume.graph
  for (const { material } of context.effects?.blendables.entries ?? NONE) yield material.graph
  for (const { material } of lightsWearing(rt.lights.store, lightFunctionMaterialOf))
    yield material.graph
}
