/**
 * WHAT COUNTS AS A BODY: a mesh the simulation holds one for.
 *
 * `hasBody` and `Bodied` read a node's physics and nothing else — they create, place and step
 * nothing. Held in `bodies.ts`, beside `createPhysicsBodies`, they made the modules that only ask
 * whether a node has a body (`../simulatedIds.ts`, `bodySlots.ts`) import the module that builds them,
 * and the package formed a ring.
 *
 * So what a body is lives here, and `bodies.ts` keeps what is about the simulation: its slots, its
 * flags, its poses.
 */

import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** A mesh the simulation holds a body for — or a group (`Group.physics`), read as one: its shape
 *  declared, no geometry (`resolveShape`), no material (its matter the default, `physicsMatterOf`). */
export type Bodied = Mesh & { physics: NonNullable<Mesh['physics']> }

/** Whether `node` holds a body: its `physics` an `ObjectPhysics`, which a mesh's or a group's
 *  accessor makes of what is set. A page's own data under that name on a node of none — a light,
 *  a bare node, a model — is no body. A world may hold objects of any kind, and only the ones the
 *  simulation was given a body for are stepped, posed, read back and saved. */
export const hasBody = (node: Object3D): node is Bodied =>
  (node as { physics?: unknown }).physics instanceof ObjectPhysics

/** Refused: a dynamic or soft body is not a direct child of the scene `root`. */
export function assertDirectChild(mesh: Bodied, root: Object3D) {
  const type = mesh.physics.type
  if (type !== 'static' && type !== 'kinematic' && mesh.parent !== root)
    throw new EngineError(
      'PHYSICS_NESTED',
      'A dynamic or soft body must be a direct child of the scene: the simulation owns its world pose.',
      { name: mesh.name },
    )
}
