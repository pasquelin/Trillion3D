import type { PhysicsPrimitive, PhysicsShape } from './options.ts'

/** The exact primitives, every type `PhysicsPrimitive` names: a body's own shape, or a compound's
 *  part. */
const PRIMITIVE_TYPES = {
  box: 0,
  sphere: 0,
  capsule: 0,
  cylinder: 0,
} satisfies Record<PhysicsPrimitive['type'], 0>
/** Every shape a body may declare, every type `PhysicsShape` names: one added there and not here
 *  fails the type check, never a page's write. */
const SHAPE_TYPES = {
  ...PRIMITIVE_TYPES,
  compound: 0,
  heightField: 0,
  hull: 0,
  triangles: 0,
} satisfies Record<PhysicsShape['type'], 0>
const PRIMITIVES: readonly string[] = Object.keys(PRIMITIVE_TYPES)
const SHAPES: readonly string[] = Object.keys(SHAPE_TYPES)

/** `given` checked a `{ type }` object of one of `types`: refused by name (`TypeError`), `what` in
 *  the refusal, where it is no such object — what was given named — or its type is none of them.
 *  The list is written out only in a refusal: a shape taken costs no string. */
function checkType(given: unknown, types: readonly string[], what: string) {
  if (typeof given !== 'object' || given === null)
    throw new TypeError(
      `${what} is { type, … } of type ${types.join(', ')}: not ${JSON.stringify(given)}.`,
    )
  const { type } = given as { type?: unknown }
  if (!types.includes(type as string))
    throw new TypeError(`${what} "${String(type)}" is none of ${types.join(', ')}.`)
}

/**
 * `shape` as a body declares it, checked where the body is made (`ObjectPhysics`): a type of shape
 * the engine makes, a compound's parts a list of one or more, each a primitive. One of none, or no
 * `{ type }` object, is refused by name (`TypeError`) at the page's write: a mesh's is no longer
 * made the hull of its vertices unsaid, a group's no longer refused at its frame as a shape its
 * scale bends, a compound's part no longer read as nothing inside the frame, nor its missing list
 * told by the runtime, nor its empty one refused by the physics worker.
 */
export function checkedShape(shape: PhysicsShape | undefined) {
  if (!shape) return shape
  checkType(shape, SHAPES, "A body's shape")
  if (shape.type !== 'compound') return shape
  if (!Array.isArray(shape.parts) || shape.parts.length === 0) {
    const listed = PRIMITIVES.join(', ')
    throw new TypeError(
      `A compound's parts are a list of one or more { type, … } of type ${listed}.`,
    )
  }
  for (const part of shape.parts) checkType(part, PRIMITIVES, "A compound's part")
  return shape
}
