import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { PlacementOf } from '../../placement/rows/rows.ts'
import type { JoinedObject } from '../../../../sdk-core/src/runtime/joined.ts'
import type { GuideHandle } from '../../modules/guides/engine.ts'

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
  /** For an instanced mesh, the placement hit: its rank among the mesh's matrices. */
  instanceId?: number
  /** For what a partition or a world's HLOD draws, the HLOD cell hit and the level it draws as. */
  hlod?: HlodHit
}

/** Where a canvas point meets a guide (`world.raycast` asked its `guides`): the guide, which part
 *  of it, the world point and how far along the ray. Told from a scene's hit by `guide`. */
export interface GuideIntersection {
  /** The guide met: the handle `guides.lines`, `points` or `add` answered. */
  guide: GuideHandle
  /** The node of the object `guides.add` drew whose mesh the part met is of — of a helper, of a
   *  page's mesh drawn as faces —; `null` for a guide `lines` or `points` drew. */
  object: Object3D | null
  /** The segment, dot or triangle met, its rank among those `object`'s mesh draws, or among those
   *  of `positions` — two ends a segment, one position a dot. */
  index: number
  /** The world point met: where the ray meets a face, else the point of the line or the dot
   *  nearest the ray. */
  point: Vector3
  /** How far along the ray `point` lies, world units. */
  distance: number
}

/** The HLOD cell a hit lies in (`WorldRoots.chain`, its rank there) and the level it draws as, the
 *  HLOD view's colours: -1 the object itself, 0 its HLOD 0 cell's actor, n an actor of level n —
 *  the cell an object's own HLOD 0 cell, an actor's its own cell. */
export type HlodHit = {
  /** The cell's rank in `WorldRoots.chain`. */
  cell: number
  /** The level drawn: -1 the object itself, 0 an HLOD 0 cell's actor, n an actor of level n. */
  level: number
}

/** What the engine's ray query answers (`Engine.castRay`): the intersection, its `object`
 *  the node that drew it as the engine holds it — a loaded model's own graph node, which its
 *  placements share, or the mesh its partition's cells place copies of —, the placement of its
 *  model the row hit draws (0 for any other node) and, for a row a cell placed, the rank of its node
 *  in the model's source (`source`) — -1 for one that places none, an HLOD actor's —: what the
 *  world's raycast names the placed node by (`placedNodeOf`). */
export type EngineHit = Intersection & { placement: number; source?: number }

/** The objects a ray may meet: those under `objects` alone when given, never those under
 *  `skip`. */
export type RayFilter = {
  objects?: readonly RootTarget[]
  skip?: readonly RootTarget[]
}

/** What a ray's filter or a selection names (`frame/render/targetRoots.ts`): a node with
 *  its subtree, or the graph of a loaded model at one of its placements (`placement`) — the rows of
 *  that placement alone of those the graph its placements share draws —, or at the `placements`
 *  ranks from it a model's instances hold, one per copy (1 unset); only those `keeps` holds when
 *  given: a node inside the model, the rows it places (`session/world/models/nodeRows.ts`). */
export type RootTarget =
  | Object3D
  | {
      readonly graph: Object3D
      readonly placement: number
      readonly placements?: number
      readonly keeps?: RowsUnder
    }

/** The rows of a placement a node inside a loaded model places: those whose anchor — the graph
 *  node a row hangs from (`anchor`), the same for every node of one model — lies in the subtree of
 *  `node`, the graph node it stands for (`session/world/models/nodeRows.ts`). */
export type RowsUnder = {
  readonly node: Object3D
  anchor(at: PlacementOf): Object3D | undefined
}

/** What the world lends the engine (`EngineContext.placedTargets`): the nodes a page
 *  names — a ray's filter, an outline's objects, a view's lists and its owner — as the roots name
 *  them, a loaded model one placement at a time (`of`, `session/world/models/placedTargets.ts`),
 *  and the revision of the scene's shape it reads them at, which moves whenever a node entered,
 *  left or changed parent (`revision`): what the engine keeps of an answer is keyed on it. */
export type PlacedTargets = JoinedObject & {
  of(nodes: readonly Object3D[]): readonly RootTarget[]
  readonly revision: number
}

/** How far a ray reaches, and how near a line it must pass to meet it, in world units — and that
 *  much more per world unit of its way (`lineSlope`), the cone a pointer's pixels open —, and the
 *  view-projection, column-major, of the camera its sprites face (`facing`), each met on its quad as
 *  that view draws it: none, no sprite is met. */
export type RayReach = {
  reach?: number
  lineReach?: number
  lineSlope?: number
  facing?: ArrayLike<number>
}
