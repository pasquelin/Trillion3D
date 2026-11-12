/**
 * A GROUP'S BODY: what `Group.physics` holds once it is set.
 *
 * A group has no geometry: its body stands on a shape declared whole — a primitive, a compound of
 * them or a height field —, never on one read from vertices (`'hull'`, `'triangles'`), and it is
 * never a soft body, whose vertices are a mesh's. The rule lives with the physics, beside the body
 * it makes, and the scene graph's node keeps a setter of two lines.
 */
import { EngineError } from '../contracts/cache.ts'
import { ObjectPhysics } from './objectPhysics.ts'
import type { PhysicsOption } from './options.ts'
import { isSoftType } from './soft/soft.ts'

/** What a refusal names: the group's name. */
type Named = { readonly name: string }

/** Every shape a group's body may declare, as a refusal names them. */
const DECLARED =
  "a box, sphere, capsule or cylinder, { type: 'compound', parts } or a height field"

/** Refused, `PHYSICS_FAILED` naming the group `node`: `why`, then what it takes `instead`. */
const refused = (node: Named, why: string, instead: string) =>
  new EngineError('PHYSICS_FAILED', `The group "${node.name}" ${why}: ${instead}.`, {
    name: node.name,
  })

/**
 * The body the group `node` holds once `option` is set on it, `null` for none. Refused at the
 * write, `PHYSICS_FAILED` naming the group, before anything is kept, each refusal saying why: a
 * soft body — read from the raw option, before its settings are read as a body's, whatever shape
 * it gives —, then a body with no shape declared or one read from vertices, told every shape a
 * group takes.
 */
export function groupBodyOf(option: PhysicsOption | ObjectPhysics | null, node: Named) {
  if (option === null) return null
  if (typeof option === 'object' && isSoftType(option.type))
    throw refused(
      node,
      `cannot be a ${option.type}`,
      "a soft body's vertices are a mesh's: set it on a mesh",
    )
  const body = option instanceof ObjectPhysics ? option : new ObjectPhysics(option)
  const shape = body.shape?.type
  if (!shape || shape === 'hull' || shape === 'triangles')
    throw refused(
      node,
      'has no geometry to take a shape from',
      `declare its body's shape (${DECLARED}), or set physics on a mesh`,
    )
  return body
}
