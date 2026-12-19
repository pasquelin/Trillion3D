/**
 * WHETHER THE MESHES A RESOLUTION STILL READS HOLD A SESSION'S FIRST IMAGE (`readingHolds`), one
 * by one, by the box each draws in the world: a mesh whose box the view's test `holds` keeps — the
 * view's band 1 (`viewBand.ts`) — holds it, one whose box is not known holds it too, the others
 * land after the first image, which shows none of them yet.
 *
 * Cost: O(placements) per mesh read, no allocation.
 */
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
import { geometryBox } from './meshRecords.ts'
import { instanceWorld } from './poses/poseSeat.ts'

/** What a view keeps of a box (min x, y, z, max x, y, z): whether its band holds the first image. */
export type BoxHolds = (box: ArrayLike<number>) => boolean

const composed = new Float64Array(16),
  box = new Float64Array(6)

/** `out` grown by the box `min`–`max` turned by the column-major matrix `m`: its eight corners. */
function growTurned(
  out: Float64Array,
  m: ArrayLike<number>,
  min: { x: number; y: number; z: number },
  max: { x: number; y: number; z: number },
) {
  for (let corner = 0; corner < 8; corner++) {
    const x = corner & 1 ? max.x : min.x,
      y = corner & 2 ? max.y : min.y,
      z = corner & 4 ? max.z : min.z
    for (let k = 0; k < 3; k++) {
      const v = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k]
      if (v < out[k]) out[k] = v
      if (v > out[3 + k]) out[3 + k] = v
    }
  }
}

/** The box `mesh` draws in the world, every placement of an instanced one shown, written in
 *  `out`; false when it draws none or its geometry holds no vertex: no box known. */
export function meshWorldBox(mesh: Mesh, out: Float64Array) {
  const local = geometryBox(mesh)
  if (!local) return false
  out.fill(Infinity, 0, 3)
  out.fill(-Infinity, 3, 6)
  if (!isInstancedNode(mesh)) growTurned(out, mesh.matrixWorld.elements, local.min, local.max)
  else
    for (let at = 0; at < mesh.count; at++)
      if (mesh.getVisibleAt(at))
        growTurned(out, instanceWorld(composed, mesh, at), local.min, local.max)
  return out[0] <= out[3]
}

/** Whether a mesh of `reading` holds the first image: its box kept by `holds`, or not known; every
 *  one when no view test is given, and so does a read that lists none yet (`reading` absent: a
 *  round whose read has not begun). */
export function readingHolds(reading: ReadonlySet<Mesh> | undefined, holds?: BoxHolds) {
  if (!holds || !reading) return true
  for (const mesh of reading) if (!meshWorldBox(mesh, box) || holds(box)) return true
  return false
}
