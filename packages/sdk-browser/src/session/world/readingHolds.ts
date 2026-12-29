/**
 * WHETHER THE MESHES A RESOLUTION STILL READS HOLD A SESSION'S FIRST IMAGE (`readingHolds`), one
 * by one, by the box each draws in the world and the stand-in shown for it (`MeshStandIn`): a mesh
 * whose box the view's test `holds` keeps — ahead and bare, or ahead nearer than its stand-in
 * strays by a pixel (`veilHoldsBox`, `viewBand.ts`) — holds it, one whose box is not known holds it
 * too, the others land after the first image, which shows their stand-ins or none of them yet. One
 * whose stand-in strays by nothing (0), drawn under the pixel error of the mesh's own cut, holds
 * nothing, however near (#1606).
 *
 * Cost: O(placements) per mesh read, no allocation.
 */
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
import { geometryBox } from './meshRecords.ts'
import { instanceWorld } from './poses/instanceWorld.ts'
import { loadPriorityOf } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { LOAD_PRIORITY } from '../../../../sdk-core/src/contracts/loadPriority.ts'
import { maxStretch } from '../../../../math/src/projection/projectionOracles.ts'

/** What a view keeps of a box (min x, y, z, max x, y, z): whether it holds the first image,
 *  `standIn` the geometric error, metres, of the simplified version of what it bounds shown — none,
 *  undefined (`veilHoldsBox`). */
export type BoxHolds = (box: ArrayLike<number>, standIn?: number) => boolean

/** A mesh's stand-in: the geometric error, in the mesh's own units, of the simplified version of
 *  `mesh` shown while its own cut is on its way, 0 for one whose levels the pixel error picks as it
 *  does the cut's (`cuts.ts`, `standInFor`); undefined while none is shown. `readingHolds` scales it by the largest placement, read with the box. */
export type MeshStandIn = (mesh: Mesh) => number | undefined

/** No mesh has a stand-in shown: each one ahead holds the first image till its cut lands. */
export const NO_STAND_IN: MeshStandIn = () => undefined

const composed = new Float64Array(16),
  box = new Float64Array(6),
  stretch = new Float64Array(1)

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
 *  `out`; false when it draws none or its geometry holds no vertex: no box known. Given `most`, the
 *  largest stretch it is placed with (`maxStretch`), read in the same walk of its placements, is
 *  written in its slot `[0]`: what turns a length in its units into metres at most. */
export function meshWorldBox(mesh: Mesh, out: Float64Array, most?: Float64Array) {
  const local = geometryBox(mesh)
  if (!local) return false
  out.fill(Infinity, 0, 3)
  out.fill(-Infinity, 3, 6)
  if (most) most[0] = 0
  if (!isInstancedNode(mesh)) place(out, mesh.matrixWorld.elements, local, most)
  else
    for (let at = 0; at < mesh.count; at++)
      if (mesh.getVisibleAt(at)) place(out, instanceWorld(composed, mesh, at), local, most)
  return out[0] <= out[3]
}

/** `out` grown by `local` placed by `m` (`growTurned`), and `most` by its stretch. */
function place(
  out: Float64Array,
  m: ArrayLike<number>,
  local: NonNullable<ReturnType<typeof geometryBox>>,
  most?: Float64Array,
) {
  growTurned(out, m, local.min, local.max)
  if (most) most[0] = Math.max(most[0], maxStretch(m))
}

/** Whether a mesh of `reading` holds the first image: one of a `critical` load priority wherever it
 *  stands, none of a `deferred` one (`loadPriorityOf`), any other by its box kept by `holds` with
 *  its stand-in (`standIn`), scaled as it is placed, or not known; every one when no view test is
 *  given, and so does a read that lists none yet (`reading` absent: a round whose read has not
 *  begun), or an empty one with no test at all. A mesh destroyed meanwhile holds nothing, view test
 *  or not. Given `only`, the meshes it refuses hold nothing, and a read with none it keeps holds
 *  nothing either. */
export function readingHolds(
  reading: ReadonlySet<Mesh> | undefined,
  holds?: BoxHolds,
  standIn: MeshStandIn = NO_STAND_IN,
  only?: (mesh: Mesh) => boolean,
) {
  if (!reading || (!holds && !only && reading.size === 0)) return true
  for (const mesh of reading) {
    // A mesh destroyed while it was read is never drawn: it holds nothing, and its parent, which
    // its priority is read from, is no longer there to read.
    if (mesh._alive === false) continue
    if (only && !only(mesh)) continue
    if (!holds) return true
    const error = standIn(mesh)
    if (error === 0) continue
    const priority = loadPriorityOf(mesh)
    if (priority <= LOAD_PRIORITY.critical) return true
    if (priority >= LOAD_PRIORITY.deferred) continue
    if (error === undefined) {
      if (!meshWorldBox(mesh, box) || holds(box)) return true
    } else if (!meshWorldBox(mesh, box, stretch) || holds(box, error * stretch[0])) return true
  }
  return false
}
