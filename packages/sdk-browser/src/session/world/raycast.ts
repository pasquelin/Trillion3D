import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type {
  CollisionChannel,
  CollisionOptions,
} from '../../../../sdk-core/src/physics/collisionChannels.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import type { Engine } from '../engine/types.ts'
import type { EngineHit, Intersection, RootTarget } from '../../api/query/types.ts'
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
import { drawnAspect } from '../../api/viewportApi.ts'
import { drawnRect, rectAspect } from './viewRect.ts'
import { drawnView, drawnZoom, perspectiveSlope } from '../../../../math/src/projection/camera.ts'
import type { ViewRect } from './views.ts'
import {
  asksPhysics,
  physicsRaycast,
  type OverlapShape,
  type PhysicsRaycastOptions,
} from '../../physics/raycast.ts'
import type { RagdollPartControl } from '../../physics/ragdoll/ragdollTypes.ts'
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
  /** The objects tested, with their subtrees — a loaded model each placement alone, a node of its
   *  file (`getObjectByName`, `bone`) the rows it and its subtree place in that placement —;
   *  unset, the whole scene. */
  objects?: readonly Object3D[]
  /** The objects passed by, with their subtrees, as `objects` names them; none by default. */
  skip?: readonly Object3D[]
  /** The farthest a hit may lie along the ray, in world units, a number of 0 or more
   *  (`INVALID_RAYCAST_REACH` otherwise, as `world.raycastNow` reads its own); unset, as far as the
   *  world draws. */
  reach?: number
  /** The `helper` marks are met too — a light's or a camera's helper —; passed by otherwise. */
  helpers?: boolean
  /** How near a line the ray must pass to hit it, in world units: 1 by default, 0 never hits a line. */
  lineThreshold?: number
  /** How near a line the ray must pass to hit it, in CSS pixels of the view it is cast through —
   *  the world's camera over its canvas or its rectangle (`world.viewport`) —, the same on the
   *  screen at every distance, as Unreal reads its hit proxies around the pointer: a line, a lamp
   *  body's outline, taken a few pixels off. Added to `lineThreshold`, a number of 0 or more
   *  (`INVALID_RAYCAST_REACH` otherwise). @defaultValue 0 */
  linePixels?: number
}

const drawn: ViewRect = { x: 0, y: 0, width: 0, height: 0 }

/**
 * The world ray through a canvas point, as `camera` draws it: the point is read on the canvas's CSS
 * box, the picture's shape is the drawing buffer's the frame is drawn at. Through `viewport`, a
 * rectangle of the canvas a view is drawn over (`world.addView({ viewport })`, `world.viewport`),
 * the point is read in that rectangle and the picture is that view's, as three.js's
 * `TransformControls` reads its viewport: four views on one canvas each cast their own rays. A
 * camera that keeps its own shape (`Camera.constrainAspectRatio`) is read in its picture, inside
 * the black bars (`drawnRect`), as Unreal deprojects in its constrained view rectangle.
 */
export function canvasRay(
  camera: Camera,
  canvas: HTMLCanvasElement,
  at: CanvasPoint,
  out?: Ray,
  viewport?: ViewRect,
) {
  const picture = drawnRect(canvas, viewport, camera, drawn)
  const width = picture ? picture.width : canvas.clientWidth,
    height = picture ? picture.height : canvas.clientHeight
  if (!(width > 0 && height > 0))
    throw new EngineError('RAYCAST_NO_VIEW', 'The canvas has no size to aim through', {
      width,
      height,
    })
  const left = picture?.x ?? 0,
    top = picture?.y ?? 0
  const [x, y] = [((at.x - left) / width) * 2 - 1, 1 - ((at.y - top) / height) * 2]
  return camera.rayThrough(x, y, viewAspect(canvas, picture), out)
}

/** The shape a view of `canvas` is drawn at, its width over its height: over `viewport`, a
 *  rectangle of it (`rectAspect`), or over the whole canvas (`drawnAspect`). */
export const viewAspect = (canvas: HTMLCanvasElement, viewport: ViewRect | undefined) =>
  viewport ? rectAspect(canvas, viewport) : drawnAspect(canvas)

/** The cone `pixels` CSS pixels open around a ray through `camera`, over the view of `canvas` its
 *  `viewport` names or the whole canvas, at the camera's own shape inside either where it keeps one:
 *  in an orthographic view, a reach in world units the same at every distance; in a perspective
 *  one, a slope — world units a unit of the ray's way. */
function pixelCone(
  camera: Camera,
  canvas: HTMLCanvasElement,
  viewport: ViewRect | undefined,
  pixels: number,
) {
  const picture = drawnRect(canvas, viewport, camera, drawn)
  const height = picture ? picture.height : canvas.clientHeight
  if (!(pixels > 0 && height > 0)) return { reach: 0, slope: 0 }
  // World units a CSS pixel spans: a perspective view's a unit ahead, an orthographic one's, in the
  // picture the camera draws (`drawnZoom`).
  const zoom = drawnZoom(camera)
  if (camera.projection === 'perspective')
    return { reach: 0, slope: (pixels * 2 * perspectiveSlope(camera.fov, zoom)) / height }
  const box = drawnView(camera, viewAspect(canvas, picture), zoom)
  return { reach: (pixels * 2 * box[3]!) / height, slope: 0 }
}

/** The world ray `at` names — a canvas point through the camera, or a ray —, its direction a unit
 *  vector, so every distance is in world units whatever length the page gave it. */
function worldRay(
  camera: Camera,
  canvas: HTMLCanvasElement,
  at: CanvasPoint | Ray,
  viewport: ViewRect | undefined,
) {
  const ray = (at as Ray).isRay
    ? (at as Ray)
    : canvasRay(camera, canvas, at as CanvasPoint, undefined, viewport)
  return new Ray(ray.origin.clone(), ray.direction.clone().normalize())
}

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

/**
 * `world.raycast` for one world — its camera as it stands, its session's engine, its physics when
 * on —, always a promise. By default the engine's ray query answers (`Engine.castRay`): the nearest
 * triangle the world draws, at the finest detail it holds — a loaded model on its own triangles, a
 * deformed mesh where it is drawn —, traced on the GPU with every ray cast in the same tick and
 * answered a frame or so later, the main thread never waiting. A line is hit where the ray passes
 * within `lineThreshold` of it, a point on its dot; sprites are passed by, and so are the `helper`
 * marks unless asked (`helpers`); a world opening its session traces the ray once it is open
 * (`opened`), one with no session open or on its way, disposed or hidden answers `null`, a sizeless canvas rejects
 * (`RAYCAST_NO_VIEW`). Asked `{ exact: true }` or `{ shape }` (a sphere, box or
 * capsule swept along the ray; `maxDistance` defaults to the camera's `far`), the physics answers
 * instead, on its collision shapes and cooked triangles, the hit then naming the glTF `material` of
 * a cooked triangle: against the bodies of the last step, holding back none, however often it is
 * asked (`physicsRaycast`). The type is spelled out: the physics' option types stay inside the
 * engine.
 */
export const createWorldRaycast = (
  camera: () => Camera,
  canvas: HTMLCanvasElement,
  physics: () => PhysicsSession | null,
  engine: () => Engine | undefined,
  /** The loaded models the scene holds now, whose placements a hit names its node by. */
  models: () => Iterable<LoadedModel> = () => [],
  /** Whether the world holds a live session once its opening is through (`runtime.opened`): what
   *  a ray cast before it opens waits for. */
  opened: () => Promise<boolean>,
  /** The rectangle of the canvas the main view is drawn over (`world.viewport`), none for the
   *  whole: a canvas point is read in it. */
  viewport: () => ViewRect | undefined = () => undefined,
  /** What the world draws still though its scene lost it, which no ray meets
   *  (`contents.leftBehind`). */
  leftBehind: () => readonly RootTarget[] | undefined = () => undefined,
) =>
  (async (at: CanvasPoint | Ray, options: RaycastOptions | PhysicsRaycastOptions = {}) => {
    const ray = worldRay(camera(), canvas, at, viewport())
    if (asksPhysics(options)) return physicsRaycast(physics(), ray, options, camera().far)
    const given = options as RaycastOptions
    const { objects, skip = [], reach, helpers, lineThreshold = 1, linePixels = 0 } = given
    for (const [name, value] of [
      ['reach', reach ?? 0],
      ['linePixels', linePixels],
    ] as const)
      // A number: `'5' >= 0` holds, and a text would reach the engine as a distance.
      if (!(typeof value === 'number' && value >= 0))
        throw new EngineError('INVALID_RAYCAST_REACH', `A raycast ${name} is 0 or more`, {
          [name]: value,
        })
    const cone = pixelCone(camera(), canvas, viewport(), linePixels)
    // A world opening its session answers once it can trace: never a miss it never looked for.
    if (!engine() && !(await opened())) return null
    // The helper marks are a list of their own (`helperRoots`), read as the ray is cast: the page's
    // `skip` joins it. The engine names a loaded model of them as the world lends it.
    const skipped = helpers ? skip : helperRoots().concat(skip),
      left = leftBehind()
    const filter = {
      objects,
      skip: left ? (skipped as readonly RootTarget[]).concat(left) : skipped,
    }
    const lineReach = lineThreshold + cone.reach
    const hit = await engine()?.castRay(ray, filter, { reach, lineReach, lineSlope: cone.slope })
    return hit ? placedHit(models(), hit) : null
  }) as {
    (at: CanvasPoint | Ray, options?: RaycastOptions): Promise<Intersection | null>
    (
      at: CanvasPoint | Ray,
      options: {
        exact?: true
        shape?: OverlapShape
        maxDistance?: number
        ignore?: Object3D
        channel?: Pick<CollisionOptions, 'objectType' | 'responses'>
        objectTypes?: readonly (CollisionChannel | number)[]
      },
    ): Promise<(Intersection & { material: number; part?: RagdollPartControl }) | null>
  }
