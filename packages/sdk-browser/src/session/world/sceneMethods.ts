import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { PhysicsSession } from '../../physics/session/session.ts'
import { poseNamed } from '../../scene/host/world/moveByName.ts'
import { createWorldRaycast } from './raycast.ts'
import type { Engine } from '../engine/types.ts'
import type { RootTarget } from '../../api/query/types.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import type { ViewRect } from './views.ts'
import type { Guides } from '../../guides/guideSet.ts'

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
  }
}
