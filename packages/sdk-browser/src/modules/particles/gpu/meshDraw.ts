// A pool's mesh a particle on the device (`ParticleBirth.mesh`, `meshDrawWgsl.ts`): its triangles'
// corners, three a triangle, four floats each, in rows of its arena's tables, uploaded when the page
// gives another mesh; the draw's vertices a particle — a mesh's corners, a disc's four — written into
// its window's head, and its sorted list's, whenever they change. Nothing is written at an image
// where nothing changed.
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import type { ParticleMeshDraw } from '../../../../../sdk-core/src/modules/particles/particleModules.ts'
import { DISC_VERTICES } from './particlesWgsl.ts'
import type { PoolState } from './poolModules.ts'
import { headAt, roomForRows, rowAt } from './arena.ts'

/** `mesh`'s corners, three a triangle, `x, y, z, 1` each, its indices read where it has them. */
function meshCorners(mesh: ParticleMeshDraw) {
  const { positions, indices } = mesh,
    count = indices?.length ?? positions.length / 3,
    out = new Float32Array(count * 4)
  for (let c = 0; c < count; c++) {
    const v = indices ? indices[c] : c
    for (let a = 0; a < 3; a++) out[c * 4 + a] = positions[v * 3 + a]
    out[c * 4 + 3] = 1
  }
  return out
}

/** The one word of `vertices` the heads are written with. */
const head = new Uint32Array(1)

/** `kept`'s corners brought to `pool`'s mesh where its look draws one — uploaded into rows of its
 *  arena's tables for a new mesh, given back where it has none —, and its heads' vertices a
 *  particle: a mesh's corners, else a disc's. */
export function refreshCorners(device: GPUDevice, kept: PoolState, pool: ParticlePool) {
  const mesh = kept.look.mesh === 'none' ? undefined : pool.spawn.mesh,
    { arena } = kept
  if (mesh !== kept.cornersOf) {
    kept.cornersOf = mesh
    if (kept.cornerRows) arena.rows.give(kept.cornerRows)
    kept.cornerRows = undefined
    if (mesh) {
      const corners = meshCorners(mesh)
      kept.cornerRows = arena.rows.take(corners.length / 4)
      roomForRows(arena, kept.cornerRows.start + kept.cornerRows.size)
      device.queue.writeBuffer(arena.tables, rowAt(kept.cornerRows.start), corners)
    }
  }
  const vertices = mesh ? (mesh.indices?.length ?? mesh.positions.length / 3) : DISC_VERTICES
  if (vertices === kept.vertices) return
  kept.vertices = head[0] = vertices
  device.queue.writeBuffer(arena.state, headAt(kept.member), head)
  // A ribbon's list writes its own; a sorted pool's draws its window's vertices.
  if (kept.sortList && kept.look.ribbon === 'none') device.queue.writeBuffer(kept.sortList, 0, head)
}
