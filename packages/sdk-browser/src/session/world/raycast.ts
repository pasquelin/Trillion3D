import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import type { Engine } from '../engine/types.ts'
import type { EngineHit, Intersection, RayTarget } from '../../api/query/types.ts'
import { placedNodeOf, placementIndex, type LoadedModel } from './models/loadedModel.ts'
import { helperRoots } from './helperMark.ts'
import { drawnAspect } from '../../api/viewportApi.ts'
import {
  asksPhysics,
  physicsRaycast,
  type OverlapShape,
  type PhysicsRaycastOptions,
} from '../../physics/raycast.ts'
import type { PhysicsSession } from '../../physics/session/session.ts'

/** A point of the canvas, in CSS pixels from its top-left corner: `event.offsetX`, `offsetY`. */
export type CanvasPoint = {
  /** CSS pixels from the canvas's left edge. */
  x: number
  /** CSS pixels from the canvas's top edge. */
  y: number
}

/** What `world.raycast` may be told; every field is optional. */
export interface RaycastOptions {
  /** The objects tested, with their subtrees — a loaded model each placement alone —; unset, the
   *  whole scene. */
  objects?: readonly Object3D[]
  /** The objects passed by, with their subtrees, as `objects` names them; none by default. */
  skip?: readonly Object3D[]
  /** The farthest a hit may lie along the ray, in world units, 0 or more (`INVALID_RAYCAST_REACH`
   *  otherwise); unset, as far as the world draws. */
  reach?: number
  /** The `helper` marks are met too — a light's or a camera's helper —; passed by otherwise. */
  helpers?: boolean
  /** How near a line the ray must pass to hit it, in world units: 1 by default, 0 never hits a line. */
  lineThreshold?: number
}

/** The world ray through a canvas point, as the world's camera draws it: the point is read on
 *  the canvas's CSS box, the picture's shape is the drawing buffer's the frame is drawn at. */
export function canvasRay(camera: Camera, canvas: HTMLCanvasElement, at: CanvasPoint, out?: Ray) {
  const width = canvas.clientWidth,
    height = canvas.clientHeight
  if (!(width > 0 && height > 0))
    throw new EngineError('RAYCAST_NO_VIEW', 'The canvas has no size to aim through', {
      width,
      height,
    })
  const [x, y] = [(at.x / width) * 2 - 1, 1 - (at.y / height) * 2]
  return camera.rayThrough(x, y, drawnAspect(canvas), out)
}

/** The world ray `at` names — a canvas point through the camera, or a ray —, its direction a unit
 *  vector, so every distance is in world units whatever length the page gave it. */
function worldRay(camera: Camera, canvas: HTMLCanvasElement, at: CanvasPoint | Ray) {
  const ray = (at as Ray).isRay ? (at as Ray) : canvasRay(camera, canvas, at as CanvasPoint)
  return new Ray(ray.origin.clone(), ray.direction.clone().normalize())
}

/** The top node of the tree `node` lies in: a loaded model's graph, or the scene. */
function topOf(node: Object3D) {
  let top = node
  while (top.parent) top = top.parent
  return top
}

/** Whether `node` or one of its ancestors is among `listed`. */
function heldBy(listed: ReadonlySet<Object3D>, node: Object3D) {
  for (let up: Object3D | null = node; up; up = up.parent) if (listed.has(up)) return true
  return false
}

/** `nodes` as the engine's filter names them (`RayTarget`): each as it is, and each loaded model of
 *  `models` one of them is or holds as that model's graph at its placement — the graph its
 *  placements share holds no node of the page's. `nodes` itself when it holds no model. */
function rayTargets(models: Iterable<LoadedModel>, nodes: readonly Object3D[]) {
  if (!nodes.length) return nodes
  const listed = new Set(nodes)
  let targets: RayTarget[] | undefined
  for (const model of models)
    if (heldBy(listed, model))
      (targets ??= [...nodes]).push({
        graph: model.record.scene.source,
        placement: placementIndex(model),
      })
  return targets ?? nodes
}

/** The intersection a page reads of the engine's `hit`: a node of a loaded model's graph named as
 *  the placement of it the hit drew holds it (`placedNodeOf`), among the `models` the scene holds —
 *  under the model the page placed, never the graph its placements share —, none when the scene
 *  holds that placement no more; any other node as the engine named it. */
function placedHit(models: Iterable<LoadedModel>, hit: EngineHit): Intersection | null {
  const { placement, source, point, normal, distance, face } = hit
  const graph = topOf(hit.object)
  let placed = false
  for (const model of models) {
    if (model.record.scene.source !== graph) continue
    if (placementIndex(model) === placement) {
      const object = placedNodeOf(model, hit.object, source)
      return { object, point, normal, distance, face }
    }
    placed = true
  }
  return placed ? null : { object: hit.object, point, normal, distance, face }
}

/**
 * `world.raycast` for one world — its camera as it stands, its session's engine, its physics when
 * on —, always a promise. By default the engine's ray query answers (`Engine.castRay`): the nearest
 * triangle the world draws, at the finest detail it holds — a loaded model on its own triangles, a
 * deformed mesh where it is drawn —, traced on the GPU with every ray cast in the same tick and
 * answered a frame or so later, the main thread never waiting. A line is hit where the ray passes
 * within `lineThreshold` of it, a point on its dot; sprites are passed by, and so are the `helper`
 * marks unless asked (`helpers`); a world whose session is not open answers `null`, a sizeless
 * canvas rejects (`RAYCAST_NO_VIEW`). Asked `{ exact: true }` or `{ shape }` (a sphere, box or
 * capsule swept along the ray; `maxDistance` defaults to the camera's `far`), the physics answers
 * instead, on its collision shapes and cooked triangles, the hit then naming the glTF `material` of
 * a cooked triangle. The type is spelled out: the physics' option types stay inside the engine.
 */
export const createWorldRaycast = (
  camera: () => Camera,
  canvas: HTMLCanvasElement,
  physics: () => PhysicsSession | null,
  engine: () => Engine | undefined,
  /** The loaded models the scene holds now, whose placements a hit names its node by. */
  models: () => Iterable<LoadedModel> = () => [],
) =>
  (async (at: CanvasPoint | Ray, options: RaycastOptions | PhysicsRaycastOptions = {}) => {
    const ray = worldRay(camera(), canvas, at)
    if (asksPhysics(options)) return physicsRaycast(physics(), ray, options, camera().far)
    const { objects, skip = [], reach, helpers, lineThreshold = 1 } = options as RaycastOptions
    if (reach !== undefined && !(reach >= 0))
      throw new EngineError('INVALID_RAYCAST_REACH', 'A raycast reach is a distance, 0 or more', {
        reach,
      })
    const held = models()
    // The helper marks are a list of their own (`helperRoots`): the page's `skip` joins it.
    const passed = helpers ? skip : helperRoots().concat(skip)
    const filter = { objects: objects && rayTargets(held, objects), skip: rayTargets(held, passed) }
    const hit = await engine()?.castRay(ray, filter, { reach, lineReach: lineThreshold })
    return hit ? placedHit(held, hit) : null
  }) as {
    (at: CanvasPoint | Ray, options?: RaycastOptions): Promise<Intersection | null>
    (
      at: CanvasPoint | Ray,
      options: {
        exact?: true
        shape?: OverlapShape
        maxDistance?: number
        ignore?: Object3D
      },
    ): Promise<(Intersection & { material: number }) | null>
  }
