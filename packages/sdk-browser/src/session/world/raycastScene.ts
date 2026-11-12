import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import type { Engine } from '../engine/types.ts'
import type { EngineHit, Intersection, RayReach, RootTarget } from '../../api/query/types.ts'
import {
  placedNodeOf,
  placementIndex,
  placementRows,
  type LoadedModel,
} from './models/loadedModel.ts'
import { isModelInstances } from './models/modelInstances.ts'
import { rowMesh } from './models/placedRows.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
import { helperRoots } from './helperMark.ts'
import type { RaycastOptions } from './raycast.ts'

/** The top node of the tree `node` lies in: a loaded model's graph, or the scene. */
function topOf(node: Object3D) {
  let top = node
  while (top.parent) top = top.parent
  return top
}

/** The intersection a page reads of the engine's `hit`: a node of a loaded model's graph named as
 *  the placement of it the hit drew holds it (`placedNodeOf`), among the `models` the scene holds —
 *  under the model the page placed, never the graph its placements share —, a model's instances
 *  with the copy hit as `instanceId`, its rank in their run; none when the scene holds that
 *  placement no more; any other node as the engine named it. */
function placedHit(models: Iterable<LoadedModel>, hit: EngineHit): Intersection | null {
  const { placement, source, point, normal, distance, face } = hit
  const hlod = hit.hlod && { hlod: hit.hlod }
  // The file's mesh a row of a placement draws, whatever object of it the placement draws.
  const met = rowMesh(hit.object),
    graph = topOf(met)
  let placed = false
  for (const model of models) {
    if (model.record.scene.source !== graph) continue
    const copy = placement - placementIndex(model)
    if (copy >= 0 && copy < placementRows(model)) {
      if (isModelInstances(model))
        return { object: model, point, normal, distance, face, instanceId: copy, ...hlod }
      const object = placedNodeOf(model, met, source)
      return { object, point, normal, distance, face, ...hlod }
    }
    placed = true
  }
  if (placed) return null
  // An instanced mesh's rows are its placements, in their order from the first (`takeRows`).
  const instance = isInstancedNode(hit.object) ? { instanceId: placement } : {}
  return { object: hit.object, point, normal, distance, face, ...instance, ...hlod }
}

/** What a world's scene holds that a ray reads: the loaded models a hit names its node by, and
 *  what it draws still though its scene lost it, which no ray meets (`contents.leftBehind`). */
export type RayScene = {
  models: () => Iterable<LoadedModel>
  leftBehind: () => readonly RootTarget[] | undefined
}

/** What `engine` traces of the scene along `ray`, within `bounds`, the objects `given` names or
 *  passes by, named as the page reads it (`placedHit`). */
export async function traceScene(
  engine: Engine,
  scene: RayScene,
  ray: Ray,
  { objects, skip = [], helpers }: RaycastOptions,
  bounds: RayReach,
) {
  // The helper marks are a list of their own (`helperRoots`), read as the ray is cast: the page's
  // `skip` joins it. The engine names a loaded model of them as the world lends it.
  const skipped = helpers ? skip : helperRoots().concat(skip),
    left = scene.leftBehind()
  const filter = {
    objects,
    skip: left ? (skipped as readonly RootTarget[]).concat(left) : skipped,
  }
  const hit = await engine.castRay(ray, filter, bounds)
  return hit ? placedHit(scene.models(), hit) : null
}
