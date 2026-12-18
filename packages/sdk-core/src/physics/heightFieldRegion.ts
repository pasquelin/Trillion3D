// A height field's region, as `ObjectPhysics.writeHeightField` names it and checks its bounds, and
// as the physics session checks its values when it sends it: apart from the field's resolution for
// the ADD command (`heightField.ts`), which the physics session alone runs, so the core holds no
// more of the height field than these checks.
import { HEIGHT_FIELD_HOLE, type HEIGHT_FIELD_WRITTEN } from './layout.ts'
import type { PhysicsHeightField } from './options.ts'

/** What `writeHeightField` writes again: samples' heights, or quads' material ranks. */
export type HeightFieldWritten = keyof typeof HEIGHT_FIELD_WRITTEN
/** A region of a height field, in samples for its heights and quads for its materials: `x` and `z`
 *  are the whole numbers of its first sample (or quad) along each side, from 0; `width` and `depth`
 *  its sizes in the same units, 1 and up. */
export type HeightFieldRegion = {
  /** The first sample (or quad) along x, a whole number from 0. */
  x: number
  /** The first sample (or quad) along z, a whole number from 0. */
  z: number
  /** The region's size along x, a whole number of 1 and up. */
  width: number
  /** The region's size along z, a whole number of 1 and up. */
  depth: number
}

/** Whether a height field holds `height`: finite as a float32 (`FLOAT32_MAX`, no ground, too). */
export const isFieldHeight = (height: number) => Number.isFinite(Math.fround(height))

/** Whether `rank` names a quad's material of a field of `materials`: one of them, or the hole. */
export const isQuadRank = (rank: number, materials: number) =>
  Number.isInteger(rank) && rank >= 0 && (rank < materials || rank === HEIGHT_FIELD_HOLE)

/** The materials of `field`'s quads: those it lists, else one, the body's own. */
export const quadMaterialCount = (field: PhysicsHeightField) => field.materials?.length ?? 1

/** Refuses a region of `what` outside height field `field` (samples for heights, quads for
 *  materials), or one not of whole numbers: what the region names, never what the field holds
 *  there, so the call that names it reads no value. */
export function checkHeightFieldBounds(
  field: PhysicsHeightField,
  what: HeightFieldWritten,
  { x, z, width, depth }: HeightFieldRegion,
) {
  const side = what === 'heights' ? field.sampleCount : field.sampleCount - 1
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

/** Refuses a region as `checkHeightFieldBounds` does, then one of a height or a rank the field
 *  cannot hold (`isFieldHeight`, `isQuadRank`): the check of what is sent, read once, as it is. */
export function checkHeightFieldRegion(
  field: PhysicsHeightField,
  what: HeightFieldWritten,
  region: HeightFieldRegion,
) {
  checkHeightFieldBounds(field, what, region)
  const { x, z, width, depth } = region
  const heights = what === 'heights',
    side = heights ? field.sampleCount : field.sampleCount - 1,
    values = heights ? field.heights : field.quadMaterials,
    materials = quadMaterialCount(field)
  if (values)
    for (let j = z; j < z + depth; j++)
      for (let i = x; i < x + width; i++) {
        const value = values[j * side + i]
        if (heights ? isFieldHeight(value) : isQuadRank(value, materials)) continue
        throw new RangeError(
          heights
            ? `A height field's heights are finite: ${value} at (${i}, ${j}).`
            : `A height field's quad ranks name one of its ${materials} materials or the hole (${HEIGHT_FIELD_HOLE}): ${value} at (${i}, ${j}).`,
        )
      }
}
