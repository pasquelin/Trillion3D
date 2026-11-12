import type { PhysicsShape } from './options.ts'

/** The exact primitives: a body's own shape, or a compound's part. */
const PRIMITIVES: readonly string[] = ['box', 'sphere', 'capsule', 'cylinder']
/** Every shape a body may declare (`PhysicsShape`). */
const SHAPES: readonly string[] = [...PRIMITIVES, 'compound', 'heightField', 'hull', 'triangles']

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
