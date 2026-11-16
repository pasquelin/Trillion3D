// A pool brought to the shape the page gave it while it lives (`ParticlePool.reshape`,
// `webgpuParticles.ts`), as Niagara reallocates an emitter's data in place: another capacity, a room
// of that size in its arena — in another where its own cannot grow so far —, the newest live
// particles carried into it at the slots their birth numbers name (`arenas.ts`), so the ring goes on
// where it stood; other births an image, nothing: its arena's partial windows hold a pool's births
// up to its capacity; a space switched, every live particle re-expressed in the new frame by one
// dispatch over its window, the first of the image's pass (`reframeWgsl.ts`). What is replaced is
// retired, never destroyed under the image that copies from it (`../../../gpu/core/frameRetire.ts`).
// Nothing is made at an image where the shape holds, and the effect is drawn at every image, before
// and after: no frame without it.
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { settleFrame } from '../../../../../sdk-core/src/modules/particles/poolShape.ts'
import { rotateByQuaternion } from '../../../../../math/src/quaternion/quaternion.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { dispatchGrid } from '../../../gpu/dispatch/grid.ts'
import { particleGroups } from './particlesWgsl.ts'
import { giveRows, type PoolState } from './poolModules.ts'
import { queueWindow } from './poolBuffers.ts'
import type { Arenas } from './arenas.ts'
import { memberArgsAt } from './arena.ts'
import { WINDOW_BYTES } from './stateWgsl.ts'
import { REFRAME } from './reframeWgsl.ts'
import type { StepSlots } from './stepSlots.ts'

/** The words written for a window and its dispatch (`writeWindow`, then copied by the queue at
 *  `queueWindow`'s call), and a column of a turn (`writeRows`), kept: a reshape allocates nothing
 *  but the carry it asks. */
const head = new Uint32Array(WINDOW_BYTES / 4),
  groups = new Uint32Array(3),
  column = new Float64Array(3)

/** Writes into `head` the window the newest `count` of `born` births span in a ring of `now` slots,
 *  `vertices` a particle: its first slot and the slots it spans — the whole ring where they wrap
 *  round it —, and into `groups` the dispatch that steps it. */
function writeWindow(born: number, count: number, now: number, vertices: number) {
  const first = (born - count) % now,
    whole = first + count > now
  head.fill(0)
  head[0] = vertices
  head[1] = whole ? now : count
  head[4] = whole ? 0 : first
  ;[groups[0], groups[1]] = dispatchGrid(particleGroups(head[1]))
  groups[2] = 1
}

/**
 * `kept` brought to `pool`'s capacity where the page changed it (`ParticlePool.reshape`): a room of
 * that capacity among `arenas`, the newest live particles that fit carried into it at the arenas'
 * next `prepare`, its window and dispatch written for them, its ring's next slot the one its next
 * birth names; where its arena changed, its rows of the one it left given back, its modules written
 * anew in the other at the image's refresh (`refreshModules`); its sort's words and list, sized by
 * the capacity, given back, and the groups that bind its place made again at their next use. Run
 * before the image steps or draws the pool.
 */
export function reshapeState(
  device: GPUDevice,
  arenas: Arenas,
  pool: ParticlePool,
  kept: PoolState,
) {
  const { ring, capacity: was, arena } = kept,
    now = pool.capacity,
    count = Math.min(was, now, ring.born)
  if (arenas.reshape(kept, was, now, ring.born, count)) giveRows(arena, kept)
  writeWindow(ring.born, count, now, kept.vertices)
  queueWindow(device, kept, head, groups)
  ring.cursor = ring.born % now
  kept.capacity = now
  for (const gone of [kept.sortWords, kept.sortList]) if (gone) retire(device, gone)
  kept.sortWords = kept.sortList = kept.sortGroup = undefined
  // The draw's group, made again at its next draw.
  kept.depth = undefined
}

/** Writes at word `base` of `floats` the move `pool.reframe` as three rows of its turn, each with
 *  its shift. */
function writeRows(floats: Float32Array, base: number, pool: ParticlePool) {
  const { turn, shift } = pool.reframe,
    at = base + REFRAME.at.rows
  for (let axis = 0; axis < 3; axis++) {
    rotateByQuaternion(column, turn, +(axis === 0), +(axis === 1), +(axis === 2))
    for (let row = 0; row < 3; row++) floats[at + row * 4 + axis] = column[row]
  }
  for (let row = 0; row < 3; row++) floats[at + row * 4 + 3] = shift[row]
}

/** Readies `kept`'s re-expression where `pool`'s space switched since its last (`reframes`): the
 *  move's words written into slot `slot` of the image's words `words` — its rows, the pool's member
 *  and first slot —, the move settled on the pool. Whether one is due: the image's pass then
 *  dispatches it first (`encodeReframes`). */
export function reframeState(words: StepSlots, slot: number, pool: ParticlePool, kept: PoolState) {
  if (kept.reframes === pool.reframes) return false
  const { floats, uints } = words.reserve(slot),
    base = words.base(slot)
  writeRows(floats, base, pool)
  uints[base + REFRAME.at.member] = kept.member
  uints[base + REFRAME.at.base] = kept.slots.start
  kept.reframes = pool.reframes
  settleFrame(pool.reframe)
  return true
}

/** The image's re-expressions in `computing`, ahead of their steps: the first `reframes` of
 *  `reframed`, each with its words at slot `reframeSlots[at]` of the image's `words`, over the
 *  window its last `bound` wrote — the dispatch read by the GPU. Returns the dispatches. */
export function encodeReframes(
  computing: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  {
    reframed,
    reframeSlots,
    reframes,
  }: { reframed: readonly PoolState[]; reframeSlots: readonly number[]; reframes: number },
  words: StepSlots,
) {
  if (!reframes) return 0
  computing.setPipeline(pipeline)
  for (let at = 0; at < reframes; at++) {
    const { arena, member } = reframed[at]
    computing.setBindGroup(0, arena.groups!.reframe, words.offset(reframeSlots[at]))
    computing.dispatchWorkgroupsIndirect(arena.args, memberArgsAt(member))
  }
  return reframes
}
