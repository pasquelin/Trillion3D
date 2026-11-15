// A pool's modules on the device (`webgpuParticles.ts`): when the page changed them
// (`ParticlePool.revision`), their words written again at its member of its arena's (`arena.ts`),
// the sets of modules its step and draw compile, its curves' table baked and its mesh shape's
// triangles uploaded into rows of its arena's tables, each taken the first time it is needed and
// given back when it no longer is. Nothing is written or made at an image where nothing changed.
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import type { ParticleMeshShape } from '../../../../../sdk-core/src/modules/particles/particleModules.ts'
import { drawModules, moduleKey, stepModules, type StepModules } from './moduleSet.ts'
import { writeParams } from './paramWords.ts'
import { PARAMS } from './stepLayout.ts'
import { bakeCurves, curved, CURVE_FLOATS, CURVE_ROWS } from './curveTable.ts'
import { meshTriangles, triangleCount } from './meshShape.ts'
import type { DrawState } from './webgpuParticleDraw.ts'
import { refreshCorners } from './meshDraw.ts'
import { paramsAt, roomForRows, rowAt, type Arena } from './arena.ts'
import type { Range } from './arenaSpace.ts'

/** A pool's GPU state: its draw's (`DrawState`, its place and ring among it), and what its step's
 *  modules were made from. */
export type PoolState = DrawState & {
  /** The capacity its room holds, the pool's shape it was last brought to (`poolReshape.ts`). */
  capacity: number
  /** The pool's switches of space its particles were last re-expressed at (`ParticlePool.reframes`). */
  reframes: number
  /** A sorted pool's sort words, and its sort's group with the step words' and its arena's
   *  generations it was made on (`poolSort.ts`). */
  sortWords?: GPUBuffer
  sortGroup?: GPUBindGroup
  sortGroupAt?: number
  sortGroupOn?: number
  /** A mesh shape's triangles among its arena's tables, and the shape they were made from. */
  meshRows?: Range
  meshOf?: ParticleMeshShape
  /** The pool's revision its modules were written at; -1 before the first. */
  revision: number
  /** Times the processor knew its window held no live particle — emptied, every particle dead,
   *  its state given back —: a count taken before the last is no one's (`poolCount.ts`). */
  epoch: number
  stepModules: StepModules
  stepKey: string
}

const words = new Float32Array(new ArrayBuffer(PARAMS.words * 4)),
  table = new Float32Array(new ArrayBuffer(CURVE_FLOATS * 4))

/** `rows` rows of `kept`'s arena's tables in place of `held` — those kept where they hold as many,
 *  given back else —; none for 0. */
function rowsOf(kept: PoolState, held: Range | undefined, rows: number) {
  const { arena } = kept
  if (held && held.size === rows) return held
  if (held) arena.rows.give(held)
  if (!rows) return undefined
  const taken = arena.rows.take(rows)
  roomForRows(arena, taken.start + taken.size)
  return taken
}

/** Gives `kept`'s rows of `arena`'s tables back — its curves', its mesh shape's, its mesh's
 *  corners' —, its modules then written anew at their next refresh (`refreshModules`). */
export function giveRows(arena: Arena, kept: PoolState) {
  for (const held of [kept.curveRows, kept.meshRows, kept.cornerRows])
    if (held) arena.rows.give(held)
  kept.curveRows = kept.meshRows = kept.cornerRows = undefined
  kept.meshOf = kept.cornersOf = undefined
  kept.revision = -1
}

/** The curves' table of `pool`, baked into its rows of its arena's tables, taken the first time,
 *  given back once it has no curve. */
function refreshCurves(device: GPUDevice, kept: PoolState, pool: ParticlePool) {
  kept.curveRows = rowsOf(kept, kept.curveRows, curved(pool.spawn) ? CURVE_ROWS : 0)
  if (kept.curveRows)
    device.queue.writeBuffer(
      kept.arena.tables,
      rowAt(kept.curveRows.start),
      bakeCurves(table, pool.spawn),
    )
}

/** The triangles of `pool`'s mesh shape in its rows of its arena's tables, uploaded when the shape
 *  is a new one, given back when it is no mesh. Returns their count. */
function refreshMesh(device: GPUDevice, kept: PoolState, pool: ParticlePool) {
  const shape = pool.spawn.shape,
    mesh = shape?.kind === 'mesh' ? shape : undefined
  if (kept.meshOf === mesh) return mesh ? triangleCount(mesh) : 0
  kept.meshOf = mesh
  const made = mesh && meshTriangles(mesh)
  kept.meshRows = rowsOf(kept, kept.meshRows, made ? made.words.length / 4 : 0)
  if (!made) return 0
  device.queue.writeBuffer(kept.arena.tables, rowAt(kept.meshRows!.start), made.words)
  return made.count
}

/** `kept`'s modules brought to `pool`'s revision (`PoolState`); returns `kept`. */
export function refreshModules(device: GPUDevice, kept: PoolState, pool: ParticlePool) {
  if (kept.revision !== pool.revision) remake(device, kept, pool)
  return kept
}

/** `kept`'s modules made again for `pool`'s revision. */
function remake(device: GPUDevice, kept: PoolState, pool: ParticlePool) {
  kept.revision = pool.revision
  kept.stepModules = stepModules(pool.spawn)
  kept.stepKey = moduleKey(kept.stepModules)
  kept.look = drawModules(pool.spawn)
  kept.lookKey = moduleKey(kept.look)
  refreshCorners(device, kept, pool)
  refreshCurves(device, kept, pool)
  const triangles = refreshMesh(device, kept, pool)
  const params = writeParams(words, pool.spawn, triangles)
  device.queue.writeBuffer(kept.arena.params, paramsAt(kept.member), params)
}
