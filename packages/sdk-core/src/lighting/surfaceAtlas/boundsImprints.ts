import { hypot3 } from '../../../../math/src/float/hypot.ts'
import type { MeshImprint, MeshImprints } from '../meshImprintsFile.ts'
import type { Vec3 } from './imprintTypes.ts'
import { directionVector } from './imprintTypes.ts'
import { dotVector3 } from '../../../../math/src/vector/vector.ts'
import { cross } from '../../../../math/src/vector/vectorTuple.ts'

/**
 * THE IMPRINTS OF A MESH THAT NO COMPILER BUILT, made from its bounds: a mesh a world cuts at run time has no `meshImprints.bin`
 * row, so its box is covered by six imprints, one for each axis-aligned direction (`directionVector`): the box seen along that
 * direction, `IMPRINT_Z_OFFSET` deeper than it, its centre moved by the offset along the direction. An imprint's facing axis is its
 * direction; its second axis is the world axis square to it that is nearest to z (to x for an imprint facing z), and its first
 * is the facing axis crossed with the second, so that the first crossed with the second is the facing axis reversed. The half extents are the box's along the imprint's
 * own axes. A mesh made so is mostly two-sided: a hit on its imprints is accepted though it matches the surface badly
 * (`MeshImprints.mostlyTwoSided`).
 */

/** How much deeper than the bounds every imprint is made, and how far forward its centre is moved, in metres. */
const IMPRINT_Z_OFFSET = 0.05

const by = (f: (axis: number) => number): Vec3 => [f(0), f(1), f(2)]

/** The first and second axes of an imprint facing `z`. */
function imprintAxes(z: Vec3): { x: Vec3; y: Vec3 } {
  const faces = Math.abs(z[2]) > Math.abs(z[0]) && Math.abs(z[2]) > Math.abs(z[1])
  // The world axis the second axis is made from, taken square to the facing axis.
  const seed: Vec3 = faces ? [1, 0, 0] : [0, 0, 1]
  const along = dotVector3(seed, z)
  const flat = by((k) => seed[k] - z[k] * along)
  const length = hypot3(flat[0], flat[1], flat[2])
  const y = cross(
    by((k) => flat[k] / length),
    z,
  )
  return { x: cross(z, y), y }
}

/** The imprints of the mesh `mesh` — a number of its own, negative where no compiled mesh's can be — whose bounds are `box` (six numbers flat, metres). */
export function meshImprintsFromBounds(mesh: number, box: ArrayLike<number>): MeshImprints {
  const min: Vec3 = [box[0], box[1], box[2]]
  const max: Vec3 = [box[3], box[4], box[5]]
  const centre = by((k) => (min[k] + max[k]) / 2)
  const half = by((k) => (max[k] - min[k]) / 2)
  const along = (axis: Vec3) => Math.abs(dotVector3(axis, half))
  const imprints: MeshImprint[] = Array.from({ length: 6 }, (_, direction) => {
    const axisZ = directionVector(direction)
    const { x: axisX, y: axisY } = imprintAxes(axisZ)
    return {
      origin: by((k) => centre[k] + IMPRINT_Z_OFFSET * axisZ[k]),
      extent: [along(axisX), along(axisY), along(axisZ) + IMPRINT_Z_OFFSET],
      axisX,
      axisY,
      axisZ,
      direction,
    }
  })
  return { mesh, hlodCell: false, mostlyTwoSided: true, min, max, imprints }
}
