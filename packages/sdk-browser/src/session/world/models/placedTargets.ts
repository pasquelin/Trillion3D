import { joined } from '../../../../../sdk-core/src/runtime/joined.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { PlacedTargets, RootTarget } from '../../../api/query/types.ts'
import { placementIndex, placementRows, type LoadedModel } from './loadedModel.ts'
import { modelAbove, nodeRows } from './nodeRows.ts'

/** Whether `node` or one of its ancestors is among `listed`. */
function heldBy(listed: ReadonlySet<Object3D>, node: Object3D) {
  for (let up: Object3D | null = node; up; up = up.parent) if (listed.has(up)) return true
  return false
}

/** `model` as the engine's filters name it: its graph at its placement, a model's instances at
 *  their run of ranks (`placements`). */
export const modelTarget = (model: LoadedModel): Extract<RootTarget, { graph: object }> => {
  const placements = placementRows(model)
  return {
    graph: model.record.scene.source,
    placement: placementIndex(model),
    ...(placements === 1 ? {} : { placements }),
  }
}

/** @internal `nodes` as the engine's filters and selections name them (`RootTarget`): each as it
 *  is; each loaded model of `models` one of them is or holds as that model's graph at its
 *  placement — the graph its placements share holds no node of the page's —, a model's instances
 *  at their run of ranks (`placements`); and each node of a model's file one of them is
 *  (`getObjectByName`, `bone`), its model not named whole, as that graph at that placement
 *  keeping the rows the node places (`nodeRows`). `nodes` itself when it names no model nor node
 *  of one. Cost: O(depth) a node and a model; a node's rows are tested as the engine reads them
 *  (`nodeRows`). */
export function placedTargets(
  models: Iterable<LoadedModel>,
  nodes: readonly Object3D[],
): readonly RootTarget[] {
  if (!nodes.length) return nodes
  const listed = new Set(nodes)
  let targets: RootTarget[] | undefined
  for (const model of models)
    if (heldBy(listed, model)) (targets ??= [...nodes]).push(modelTarget(model))
  for (const node of nodes) {
    const model = modelAbove(node)
    if (!model || heldBy(listed, model)) continue
    const keeps = nodeRows(model, node)
    if (keeps) (targets ??= [...nodes]).push({ ...modelTarget(model), keeps })
  }
  return targets ?? nodes
}

/** What a world lends its engine (`PlacedTargets`): the page's nodes named over the loaded models
 *  its scene holds, at the revision of its shape (`members.ts`). */
export const worldPlacedTargets = (members: {
  readonly models: Iterable<LoadedModel>
  readonly shape: number
}): PlacedTargets =>
  joined({
    of: (nodes) => placedTargets(members.models, nodes),
    get revision() {
      return members.shape
    },
  })
