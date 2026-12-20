import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type {
  CollisionChannel,
  CollisionOptions,
} from '../../../../sdk-core/src/physics/body/engine.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import type { Engine } from '../engine/types.ts'
import type {
  GuideIntersection,
  Intersection,
  RayReach,
  RootTarget,
} from '../../api/query/types.ts'
import type { GuideHandle, Guides } from '../../modules/guides/engine.ts'
import { guideAt } from './raycastGuides.ts'
import { traceScene, type RayScene } from './raycastScene.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import { drawnAspect } from '../../api/viewportApi.ts'
import { drawnRect, rectAspect } from './viewRect.ts'
import { drawnView, drawnZoom, perspectiveSlope } from '../../../../math/src/projection/camera.ts'
import type { ViewRect, WorldView } from './views.ts'
import {
  asksPhysics,
  physicsRaycast,
  type OverlapShape,
  type PhysicsRaycastOptions,
} from '../../physics/engine.ts'
import type { RagdollPartControl } from '../../physics/ragdoll/engine.ts'
import type { PhysicsSession } from '../../physics/session/engine.ts'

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
   *  screen at every distance: a line, a lamp
   *  body's outline, taken a few pixels off. Added to `lineThreshold`, a number of 0 or more
   *  (`INVALID_RAYCAST_REACH` otherwise); a guide's own pixels (`guides`). @defaultValue 0 */
  linePixels?: number
  /** The guides (`world.guides`) are met too, as the view draws them: every one shown (`true`),
   *  or those listed — handles `guides.lines`, `points` or `add` answered —; passed by otherwise,
   *  as the `helper` marks. A guide is drawn in pixels, so it is met at a canvas point alone, a
   *  `Ray` passing it by: the one under the point, a face the ray meets or a line or dot within
   *  half its width, else the one nearest the point within `linePixels` CSS pixels of its drawn
   *  edge; one of the foreground before anything of the scene, one of the scene's layer if nearer
   *  along the ray than what the scene draws there; none past `reach`. The hit is then a
   *  `GuideIntersection`. @defaultValue false */
  guides?: boolean | readonly GuideHandle[]
  /** The view the canvas point is read in, and every pixel (`linePixels`, `guides`) measured in:
   *  one the world added (`world.addView`), its camera over its canvas or its rectangle — each
   *  view of four on one canvas picks in its own —; the world's main view unset. */
  view?: WorldView
}

/** What a raycast reads a canvas point and its pixels in: a view's camera over its canvas, or the
 *  rectangle of it the view is drawn over. */
export type Eye = { camera: Camera; canvas: HTMLCanvasElement; viewport: ViewRect | undefined }

const drawn: ViewRect = { x: 0, y: 0, width: 0, height: 0 }

/**
 * The world ray through a canvas point, as `camera` draws it: the point is read on the canvas's CSS
 * box, the picture's shape is the drawing buffer's the frame is drawn at. Through `viewport`, a
 * rectangle of the canvas a view is drawn over (`world.addView({ viewport })`, `world.viewport`),
 * the point is read in that rectangle and the picture is that view's: four views on one canvas
 * each cast their own rays. A camera that keeps its own shape (`Camera.constrainAspectRatio`) is
 * read in its picture, inside the black bars (`drawnRect`).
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

/**
 * `world.raycast` for one world — its camera as it stands, its session's engine, its physics when
 * on —, always a promise. By default the engine's ray query answers (`Engine.castRay`): the nearest
 * triangle the world draws, at the finest detail it holds — a loaded model on its own triangles, a
 * deformed mesh where it is drawn —, traced on the GPU with every ray cast in the same tick and
 * answered a frame or so later, the main thread never waiting. A line is hit where the ray passes
 * within `lineThreshold` of it, a point on its dot, a sprite on its quad turned to the camera of the
 * view the ray is cast through, as that view draws it; the `helper` marks are passed by unless
 * asked (`helpers`); a world opening its session traces the ray once it is open (`opened`), one
 * with no session open or on its way, disposed or hidden answers `null`, a
 * sizeless canvas rejects (`RAYCAST_NO_VIEW`). Asked its `guides`, a canvas point meets them too,
 * on the CPU and at once, as the view draws them (`./raycastGuides.ts`): one of the foreground
 * answers before anything of the scene is traced, one of the scene's layer where it stands nearer
 * than what the scene draws there. A point and its pixels are read in the main view, or in the
 * `view` asked. Asked `{ exact: true }` or `{ shape }` (a sphere, box or capsule swept along the
 * ray; `maxDistance` defaults to the camera's `far`), the physics answers instead, on its collision
 * shapes and cooked triangles, the hit then naming the glTF `material` of a cooked triangle:
 * against the bodies of the last step, holding back none, however often it is asked
 * (`physicsRaycast`). The type is spelled out: the physics' option types stay inside the engine.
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
  /** The world's guides, met where a page asks them (`RaycastOptions.guides`). */
  guides?: Guides,
) => {
  const world: RaycastWorld = {
    eye: () => ({ camera: camera(), canvas, viewport: viewport() }),
    physics,
    engine,
    models,
    opened,
    leftBehind,
    guides,
  }
  return ((at: CanvasPoint | Ray, options: RaycastOptions | PhysicsRaycastOptions = {}) =>
    castThrough(world, at, options)) as WorldRaycast
}

/** `world.raycast` as a page calls it: the scene's hit where no guide is asked, and along a ray,
 *  which passes guides by; a guide's (`GuideIntersection`) too wherever options may ask guides — a
 *  canvas point asking them, or options read as `RaycastOptions` —; the physics' hit asked so. */
export type WorldRaycast = {
  (
    at: CanvasPoint | Ray,
    options?: RaycastOptions & { guides?: false },
  ): Promise<Intersection | null>
  (at: Ray, options?: RaycastOptions): Promise<Intersection | null>
  (
    at: CanvasPoint | Ray,
    options?: RaycastOptions,
  ): Promise<Intersection | GuideIntersection | null>
  (
    at: CanvasPoint | Ray,
    options: {
      exact?: true
      shape?: OverlapShape
      maxDistance?: number
      ignore?: Object3D
      collision?: Pick<CollisionOptions, 'channel' | 'responses'>
      channels?: readonly (CollisionChannel | number)[]
    },
  ): Promise<(Intersection & { material: number; part?: RagdollPartControl }) | null>
}

/** What a world's raycast reads of its world (`createWorldRaycast`): its main view, its physics,
 *  its engine, what its scene holds (`RayScene`) and its guides. */
type RaycastWorld = RayScene & {
  eye: () => Eye
  physics: () => PhysicsSession | null
  engine: () => Engine | undefined
  opened: () => Promise<boolean>
  guides?: Guides
}

/** The view `given` names (`RaycastOptions.view`), or the world's main one. */
function eyeOf({ view }: RaycastOptions, main: () => Eye): Eye {
  return view ? { camera: view.camera, canvas: view.canvas, viewport: view.viewport } : main()
}

/** How far a ray reaches and how near a line it meets, `given` checked by name
 *  (`INVALID_RAYCAST_REACH`): `linePixels` the cone it opens in the view `eye` (`pixelCone`); the
 *  sprites met turned to that view's camera, as it draws them (`facing`). */
function rayBounds(eye: Eye, given: RaycastOptions): RayReach {
  const { reach, lineThreshold = 1, linePixels = 0 } = given
  for (const [name, value] of [
    ['reach', reach ?? 0],
    ['linePixels', linePixels],
  ] as const)
    // A number: `'5' >= 0` holds, and a text would reach the engine as a distance.
    if (!(typeof value === 'number' && value >= 0))
      throw new EngineError('INVALID_RAYCAST_REACH', `A raycast ${name} is 0 or more`, {
        [name]: value,
      })
  const cone = pixelCone(eye.camera, eye.canvas, eye.viewport, linePixels)
  const { camera } = eye
  camera.updateWorldMatrix(true, false)
  const facing = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  return {
    reach,
    lineReach: lineThreshold + cone.reach,
    lineSlope: cone.slope,
    facing: facing.elements,
  }
}

/** `world.raycast` once called (`createWorldRaycast`): the guides asked picked first, at once —
 *  one of the foreground answers before any trace —, then the scene, the nearer of the two
 *  answering, a guide where they stand as far. */
async function castThrough(
  world: RaycastWorld,
  at: CanvasPoint | Ray,
  options: RaycastOptions | PhysicsRaycastOptions,
) {
  const given = options as RaycastOptions
  const eye = eyeOf(given, world.eye)
  const ray = worldRay(eye.camera, eye.canvas, at, eye.viewport)
  if (asksPhysics(options)) return physicsRaycast(world.physics(), ray, options, eye.camera.far)
  const bounds = rayBounds(eye, given)
  const guide =
    given.guides && world.guides && !(at as Ray).isRay
      ? await guideAt(world.guides, eye, at as CanvasPoint, ray, given)
      : null
  // A world opening its session answers once it can trace: never a miss it never looked for.
  if (!world.engine() && !(await world.opened())) return null
  if (guide?.foreground) return guide.hit
  const engine = world.engine()
  const hit = engine ? await traceScene(engine, world, ray, given, bounds) : null
  return guide && !(hit && hit.distance < guide.hit.distance) ? guide.hit : hit
}
