import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { PlacedTargets, RootTarget } from '../../../api/query/types.ts'
import { placementIndex, type LoadedModel } from './loadedModel.ts'

/** Whether `node` or one of its ancestors is among `listed`. */
function heldBy(listed: ReadonlySet<Object3D>, node: Object3D) {
  for (let up: Object3D | null = node; up; up = up.parent) if (listed.has(up)) return true
  return false
}

/** @internal `nodes` as the engine's filters and selections name them (`RootTarget`): each as it is, and each loaded model of
 *  `models` one of them is or holds as that model's graph at its placement — the graph its
 *  placements share holds no node of the page's. `nodes` itself when it holds no model. */
export function placedTargets(
  models: Iterable<LoadedModel>,
  nodes: readonly Object3D[],
): readonly RootTarget[] {
  if (!nodes.length) return nodes
  const listed = new Set(nodes)
  let targets: RootTarget[] | undefined
  for (const model of models)
    if (heldBy(listed, model))
      (targets ??= [...nodes]).push({
        graph: model.record.scene.source,
        placement: placementIndex(model),
      })
  return targets ?? nodes
}

/** What a world lends its engine (`PlacedTargets`): the page's nodes named over the loaded models
 *  its scene holds, at the revision of its shape (`members.ts`). */
export const worldPlacedTargets = (members: {
  readonly models: Iterable<LoadedModel>
  readonly shape: number
}): PlacedTargets => ({
  of: (nodes) => placedTargets(members.models, nodes),
  get revision() {
    return members.shape
  },
})
