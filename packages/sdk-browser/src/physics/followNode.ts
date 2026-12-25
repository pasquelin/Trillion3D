import type { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import type { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { flagsOf, type createPhysicsBodies } from './bodies/bodies.ts'
import { hasBody, misplaced, type Bodied } from './bodies/bodied.ts'
import { worldPoseOf } from './bodies/bodyFrame.ts'
import { followBody, type Following } from './cooked/cookedMoved.ts'
import { createMoveFollower } from './nodePose.ts'

/**
 * The page moved or hid a node: THE ONE WALK every body under it follows by. A page's body follows
 * by the one rescale rule (`followBody`): placed where the page put it — a kinematic one driven
 * after it (`bodies.kinematic`), any other teleported, a soft one with its vertices and its
 * simulation kept —, hidden, its flags sent again (`flagsOf`); off the scale it was made at, made
 * again at the new one (`bodies.remake`, a refusal handed to `failed`). A compiled model met on
 * the way carries its tiles and declared bodies (`tiles.moved`, `followModel`), and each compiled
 * node a body moves is put where it now stands (`createMoveFollower`). A body no more a direct
 * child of the scene `root` is placed, never made again: the next reconcile refuses it, once
 * (`misplaced`). Made once a session, the walk and what it hands `followBody` with it: a node posed
 * every frame makes no closure.
 */
export function createNodeFollower(
  bodies: Pick<
    ReturnType<typeof createPhysicsBodies>,
    'slots' | 'remake' | 'nested' | 'kinematic' | 'gpu'
  >,
  writer: CommandWriter,
  tiles: { moved(node: Object3D): void },
  follow: (node: Object3D) => void,
  failed: (error: EngineError) => void,
  root: Object3D,
) {
  const page = pageFollowing(bodies, writer, failed)
  const visit = (child: Object3D) => {
    tiles.moved(child)
    if (!hasBody(child)) return
    const owner = bodies.slots.at(child.physics._index)
    if (!owner || !('mesh' in owner) || owner.mesh !== child) return
    const pose = worldPoseOf(child)
    if (misplaced(child, root)) page.place(child, pose)
    else followBody(child, pose, page)
  }
  const followMove = createMoveFollower(bodies.nested, writer, follow)
  return (node: Object3D) => {
    node.traverse(visit)
    followMove(node)
  }
}

/** What a page's body hands `followBody`: the scale it was made at, made again at a new one
 *  (`bodies.remake`, a refusal handed to `failed`), placed — a kinematic one driven after it
 *  (`bodies.kinematic`), any other teleported — and its flags sent again (`flagsOf`). @internal
 *  exported for its tests. */
export function pageFollowing(
  bodies: Pick<ReturnType<typeof createPhysicsBodies>, 'slots' | 'remake' | 'kinematic'> &
    Partial<Pick<ReturnType<typeof createPhysicsBodies>, 'gpu'>>,
  writer: CommandWriter,
  failed: (error: EngineError) => void,
): Following<Bodied> {
  return {
    madeAt: (mesh) => {
      const owner = bodies.slots.at(mesh.physics._index)
      return owner && 'mesh' in owner ? owner.scale! : []
    },
    remake(mesh) {
      try {
        bodies.remake(mesh.physics._index)
      } catch (error) {
        failed(error as EngineError)
      }
      return null
    },
    place(mesh, { position, quaternion }) {
      const { physics } = mesh
      // One the GPU debris held is the module's from here, made there where the page put it.
      if (bodies.gpu?.debris?.moved(physics._index)) return
      if (physics.type === 'kinematic') bodies.kinematic.move(physics._index, position, quaternion)
      else writer.teleport(physics._index, position, quaternion)
      writer.flags(physics._index, flagsOf(mesh))
    },
  }
}
