// A height field's region, as `ObjectPhysics.writeHeightField` names it and checks it on the page:
// apart from the field's resolution for the ADD command (`heightField.ts`), which the physics
// session alone runs, so the core holds no more of the height field than this check.
import type { HEIGHT_FIELD_WRITTEN } from './layout.ts'
import type { PhysicsHeightField } from './options.ts'

/** What `writeHeightField` writes again: samples' heights, or quads' material ranks. */
export type HeightFieldWritten = keyof typeof HEIGHT_FIELD_WRITTEN
/** A region of a height field, in samples for its heights and quads for its materials. */
export type HeightFieldRegion = { x: number; z: number; width: number; depth: number }

/** Refuses a region of `what` outside height field `field` (samples for heights, quads for
 *  materials), or one not of whole numbers. */
export function checkHeightFieldRegion(
  field: PhysicsHeightField,
  what: HeightFieldWritten,
  region: HeightFieldRegion,
) {
  const side = what === 'heights' ? field.sampleCount : field.sampleCount - 1
  const { x, z, width, depth } = region
  const whole =
    Number.isInteger(x) && Number.isInteger(z) && Number.isInteger(width) && Number.isInteger(depth)
  if (!(whole && x >= 0 && z >= 0 && width >= 1 && depth >= 1))
    throw new RangeError(
      `A height field region is of whole numbers, sizes 1 and up: ${x}, ${z}, ${width}, ${depth}.`,
    )
  if (x + width > side || z + depth > side)
    throw new RangeError(
      `A height field region of ${what} lies within its ${side} a side: ${x}, ${z}, ${width}, ${depth}.`,
    )
}
