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

/**
 * `shape` as a body declares it, checked where the body is made (`ObjectPhysics`): a type of shape
 * the engine makes, a compound's parts each a primitive. A type of none is refused by name
 * (`TypeError`) at the page's write: a mesh's is no longer made the hull of its vertices unsaid, a
 * group's no longer refused at its frame as a shape its scale bends, a compound's part no longer
 * read as nothing inside the frame.
 */
export function checkedShape(shape: PhysicsShape | undefined) {
  if (!shape) return shape
  if (!SHAPES.includes(shape.type))
    throw new TypeError(`A body's shape "${shape.type}" is none of ${SHAPES.join(', ')}.`)
  if (shape.type === 'compound')
    for (const part of shape.parts)
      if (!PRIMITIVES.includes(part.type))
        throw new TypeError(`A compound's part "${part.type}" is none of ${PRIMITIVES.join(', ')}.`)
  return shape
}
