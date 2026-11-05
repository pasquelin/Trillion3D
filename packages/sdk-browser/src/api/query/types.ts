import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'

/** Where a ray meets what the world draws (`world.raycast`): the object hit, the world point and the
 *  surface's normal there, how far along the ray, and which drawn triangle. */
export interface Intersection {
  /** The object hit: the scene node drawn there — a mesh the page added, or a node of a loaded
   *  model, under the model. */
  object: Object3D
  /** The world point hit. */
  point: Vector3
  /** The world normal of the face hit, as its winding orients it. */
  normal: Vector3
  /** Distance from the ray's origin to `point`, world units. */
  distance: number
  /** The drawn triangle hit: its cluster, times 256, plus its rank in the cluster — the triangle the
   *  image shows, at the finest detail the engine holds, stable while that cluster stays resident. */
  face: number
}

/** @internal What the engine's ray query answers (`Engine.castRay`): the intersection, its `object`
 *  the node that drew it as the engine holds it — a loaded model's own graph node, which its
 *  placements share, or the mesh its partition's cells place copies of —, the placement of its
 *  model the row hit draws (0 for any other node) and, for a row a cell placed, the rank of its node
 *  in the model's source (`source`) — -1 for one that places none, an HLOD actor's —: what the
 *  world's raycast names the placed node by (`placedNodeOf`). */
export type EngineHit = Intersection & { placement: number; source?: number }

/** @internal The objects a ray may meet: those under `objects` alone when given, never those under
 *  `skip`. */
export type RayFilter = {
  objects?: readonly RayTarget[]
  skip?: readonly RayTarget[]
}

/** @internal What a ray's filter names: a node with its subtree, or the graph of a loaded model at
 *  one of its placements (`placement`) — the rows of that placement alone of those the graph its
 *  placements share draws. */
export type RayTarget = Object3D | { readonly graph: Object3D; readonly placement: number }

/** How far a ray reaches, and how near a line it must pass to meet it, in world units. */
export type RayReach = {
  reach?: number
  lineReach?: number
}
