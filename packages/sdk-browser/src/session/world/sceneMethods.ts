import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { PhysicsSession } from '../../physics/session/engine.ts'
import { poseNamed } from '../../scene/host/world/moveByName.ts'
import { createWorldRaycast } from './raycast.ts'
import type { Engine } from '../engine/types.ts'
import type { RootTarget } from '../../api/query/types.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import type { ViewRect } from './views.ts'
import type { Guides } from '../../modules/guides/engine.ts'
import { families } from '../host/families.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import {
  boxQuery,
  rayQuery,
  type OverlapBox,
  type SurfaceHit,
  type SurfaceOverlap,
  type SurfaceQueryOptions,
  type SurfaceWalk,
} from '../../modules/foliage/engine.ts'
import { refuseModuleOff, type ModuleWords } from './liveModuleState.ts'

/** The surfaces' family (`../../modules/foliage/surfaceCode.ts`), which a query never fetches: none read,
 *  none arrived. */
const surfaces = families.modelSurface

/**
 * A world's moves by name, and the methods it exposes over the nodes of its scene.
 *
 * `namedMove` is the one move path a world built in code takes: the node the scene's own name
 * index finds, posed from its host chain exactly as the engine's move by name poses its own
 * (`scene/host/world/moveByName.ts`), and its row marked for the next frame — the runtime hands it to the session
 * (`ExplorerSource.moveNamed`) and offers it to the page (`worldSceneMethods`). `worldSceneMethods`
 * groups the two world members that reach a scene node the page holds no handle to: picking it
 * (`world.raycast`) and moving it by its name (`world.setTransform`).
 */

/** The move by name a world takes: `nodeName` posed so its world is `matrix`, its row marked and
 *  a frame asked; a move that moves nothing asks none. No node bears the name, a non-sixteen-float pose or a non-finite one is refused
 *  by the code `namedNode`/`assertFiniteTransform` give (`scene/host/world/moveByName.ts`). */
export function namedMove(
  scene: Object3D,
  poses: { moved(node: Object3D): void },
  invalidate: () => void,
) {
  return (nodeName: string, matrix: Float32Array) => {
    const node = poseNamed(scene, nodeName, matrix)
    if (!node) return
    poses.moved(node)
    invalidate()
  }
}

/**
 * The two world members acting on a scene node by name or by a screen point:
 * - `raycast`, the nearest object a canvas point or a world ray meets (`createWorldRaycast`);
 * - `setTransform`, a node moved by its name through the engine's own name-indexed path.
 */
export function worldSceneMethods(
  camera: () => Camera,
  canvas: HTMLCanvasElement,
  physics: () => PhysicsSession | null,
  runtime: {
    moveNamed(nodeName: string, matrix: Float32Array): void
    readonly explorer: { readonly engine: Engine } | null
    /** The loaded models the scene holds now. */
    readonly models: ReadonlySet<LoadedModel>
    /** Whether the world holds a live session once its opening is through. */
    opened(): Promise<boolean>
    /** What it draws still though its scene lost it, which no ray meets. */
    leftBehind(): readonly RootTarget[] | undefined
  },
  /** The rectangle of the canvas the main view is drawn over (`world.viewport`). */
  viewport: () => ViewRect | undefined,
  /** The world's guides (`world.guides`), which a raycast meets where asked. */
  guides: Guides,
  /** The world's words on its modules (`world.modules`), which a query at once of the surfaces is
   *  refused by while its foliage module is off (`refuseModuleOff`). */
  words: ModuleWords,
  /** Whether the world's foliage module runs, the modules' own word read allocation-free
   *  (`WorldModules.runs`): a brush queries at every pointer move, the words asked only to refuse. */
  foliageRuns: () => boolean,
) {
  return {
    /** A promise of the nearest object under a canvas point (CSS pixels) or along a world ray, or
     *  `null`: the node the page added, the world point and normal hit, the distance, the drawn
     *  triangle — or, asked, the guide met there (`createWorldRaycast`). */
    raycast: createWorldRaycast(
      camera,
      canvas,
      physics,
      () => runtime.explorer?.engine,
      () => runtime.models,
      () => runtime.opened(),
      viewport,
      () => runtime.leftBehind(),
      guides,
    ),
    /**
     * Moves the node `nodeName` so that its world pose is `matrix`: a node the page does not keep
     * a handle to is reached by its name (`object.name`), looked up on the scene. The pose is a
     * world pose — the engine brings it back into the node's parent space — so a name under a
     * moved parent still lands where asked. The same route the engine takes for a page's move by
     * name, not a second one. The next frame draws it; a request that changes nothing
     * asks no frame.
     * @param nodeName - The `name` of the node to move.
     * @param matrix - Its world pose, sixteen floats in column-major order.
     * @throws `UNKNOWN_SCENE_NODE` when no node of the scene bears the name,
     * `INVALID_TRANSFORM` when `matrix` is not sixteen floats and `NON_FINITE_TRANSFORM` when one
     * of them is not finite.
     */
    setTransform(nodeName: string, matrix: Float32Array) {
      runtime.moveNamed(nodeName, matrix)
    },
    ...surfaceQueries(runtime, words, foliageRuns),
  }
}

/** The queries a world answers at once of the surfaces the models its scene holds now
 *  (`runtime.models`), the surfaces' family's code, each input checked at its door first
 *  (`../../modules/foliage/surfaceInputs.ts`), each refused while the world's foliage module is off
 *  (`words`, `refuseModuleOff`): they are the placement's queries, its surfaces let go. The world's
 *  record of them (`walk`, `SurfaceWalk`) is made by that code at the first query and written over
 *  at each, so a query makes nothing. */
function surfaceQueries(
  runtime: { readonly models: ReadonlySet<LoadedModel> },
  words: ModuleWords,
  foliageRuns: () => boolean,
) {
  let walk: SurfaceWalk | undefined
  /** The surfaces' code for the query `call`, refused while the world's foliage module is off;
   *  `null` before any surface was read. */
  const arrivedCode = (call: string) => {
    refuseModuleOff(call, 'foliage', words, foliageRuns())
    return surfaces.arrived ? surfaces.get()! : null
  }
  return {
    /**
     * The nearest triangle a world ray meets of the surfaces the scene's models hold, at once —
     * against complex collision, which a foliage brush places by —: each model shown whose surface was read (`await model.surface()`), either face, the helper
     * marks passed by unless asked, and what the physics holds no body of (a placement whose
     * `collision` is false — a model's instances, which hold none, are met all the same —, a node
     * set to collide with nothing, `setNodeCollision`); a model's instances at each copy drawn —
     * among their `count`, kept at their world's foliage density, of a scale that is not 0 (one
     * under about 1e-108 a side, whose volume no double holds, is one of 0) —, however far it
     * stands from the eye; `null` for none. Of copies hit at one distance, one is named: the first
     * the walk of their boxes reaches, not the lowest rank. A model whose surface was not read is
     * not there for the query: `null` then does not mean the ray missed it — read its surface
     * first (`await model.surface()`). Before any surface was read, `null` at once.
     * @param ray - The world ray; its direction need not be unit.
     * @param options - `objects`, `skip`, `reach` (0 or more) and `helpers` as `raycast` reads
     *   them.
     * @throws `INVALID_RAYCAST` for an origin that is not finite, a direction of no finite length
     *   above 0, or `objects` or `skip` that is no list; `INVALID_RAYCAST_REACH` for a reach below
     *   0 or not a number; `MODULE_OFF` while the world's foliage module is off.
     */
    raycastNow(ray: Ray, options?: SurfaceQueryOptions): SurfaceHit | null {
      const query = rayQuery(ray, options)
      const code = arrivedCode('world.raycastNow')
      return code && code.raycastNow(runtime.models, query, (walk ??= code.surfaceWalk()))
    },
    /**
     * The first triangle a world box meets of the surfaces the scene's models hold, at once —
     * against complex collision, which a foliage type's collision with the world tests —: each model as `raycastNow` tests it, its surface
     * read first; `null` for none. First in the walk, not in rank: of several copies the box
     * meets, the one named is the first the walk of their boxes reaches.
     * @param box - Its `center`, `halfExtents` and `rotation` (a quaternion, made unit; none, the
     *   world's axes).
     * @throws `INVALID_OVERLAP` for a centre that is not finite, half extents that are no finite
     *   numbers of 0 or more, a rotation that is not finite or of no length, or `objects` or
     *   `skip` that is no list; `MODULE_OFF` while the world's foliage module is off.
     */
    overlapNow(box: OverlapBox, options?: SurfaceQueryOptions): SurfaceOverlap | null {
      const query = boxQuery(box, options)
      const code = arrivedCode('world.overlapNow')
      return code && code.overlapNow(runtime.models, query, (walk ??= code.surfaceWalk()))
    },
  }
}
