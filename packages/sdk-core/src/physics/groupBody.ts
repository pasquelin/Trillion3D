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

/** What a refusal names: the group's name, and whether it is a spline mesh or a terrain, the
 *  groups that make themselves solid. */
type Named = { readonly name: string; readonly isSplineMesh?: true; readonly isTerrain?: true }

/** Every shape a group's body may declare, as a refusal names them. */
const DECLARED = "a box, sphere, capsule or cylinder, { type: 'compound', parts } or a height field"

/** What a refusal calls `node`, and the other way it is made solid: a spline mesh's segments and
 *  a terrain's components by their own collision (`SplineMesh.collision`, the terrain's
 *  `collision` option), another group's pieces each a mesh's body. */
const kindOf = (node: Named) =>
  node.isSplineMesh
    ? { kind: 'spline mesh', solid: 'leave its segments to its own collision (`collision`)' }
    : node.isTerrain
      ? { kind: 'terrain', solid: 'leave its components to its own collision (`collision`)' }
      : { kind: 'group', solid: 'set physics on a mesh' }

/** Refused, `PHYSICS_FAILED` naming the group `node`, of its kind: `why`, then what it takes
 *  `instead`, handed the other way its kind is made solid (`kindOf`, read once). */
const refused = (node: Named, why: string, instead: (solid: string) => string) => {
  const { kind, solid } = kindOf(node)
  const message = `The ${kind} "${node.name}" ${why}: ${instead(solid)}.`
  return new EngineError('PHYSICS_FAILED', message, { name: node.name })
}

/** What a group of no shape it can stand on takes instead: a shape declared, or its other way. */
const declare = (solid: string) => `declare its body's shape (${DECLARED}), or ${solid}`

/**
 * The body the group `node` holds once `option` is set on it, `null` for none. Refused at the
 * write, `PHYSICS_FAILED` naming the group and its kind, before anything is kept, each refusal
 * saying why: a soft body — read from the raw option, before its settings are read as a body's,
 * whatever shape it gives —, then a body with no shape declared, or one read from vertices — the
 * hull or the triangles it declared named —, told every shape a group takes — a spline mesh or a
 * terrain told of its own collision too.
 */
export function groupBodyOf(option: PhysicsOption | ObjectPhysics | null, node: Named) {
  if (option === null) return null
  if (typeof option === 'object' && isSoftType(option.type))
    throw refused(
      node,
      `cannot be a ${option.type}, whose vertices are a mesh's`,
      () => 'set it on a mesh',
    )
  const body = option instanceof ObjectPhysics ? option : new ObjectPhysics(option)
  const shape = body.shape?.type
  if (!shape) throw refused(node, 'has no geometry to take a shape from', declare)
  if (shape === 'hull' || shape === 'triangles')
    throw refused(node, `cannot take a ${shape} shape, read from vertices it has none of`, declare)
  return body
}
