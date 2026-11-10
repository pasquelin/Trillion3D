// A pool's buffers brought to the shape the page gave it while it lives (`ParticlePool.reshape`,
// `webgpuParticles.ts`), as Niagara reallocates an emitter's data in place: another capacity, a state
// of that size, the newest live particles copied into it at the slots their birth numbers name, so
// the ring goes on where it stood; other births an image, partial windows of that count; a space
// switched, every live particle re-expressed in the new frame by one dispatch over the window, the
// first of the image's pass (`reframeWgsl.ts`). What is replaced is retired, never destroyed under
// the image that copies from it (`../../gpu/core/frameRetire.ts`). Nothing is made at an image where
// the shape holds, and the effect is drawn at every image, before and after: no frame without it.
import { PARTICLE_FLOATS, type ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { settleFrame } from '../../../../sdk-core/src/fluids/poolShape.ts'
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { sequentialEntries } from '../../gpu/core/computeBindings.ts'
import { dispatchGrid } from '../../gpu/dispatch/grid.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { particleGroups, PARTICLE_STATE_HEAD } from './particlesWgsl.ts'
import { partialsBuffer, stateBuffer } from './poolBuffers.ts'
import type { PoolBuffers, PoolState } from './poolModules.ts'
import { REFRAME_BYTES } from './reframeWgsl.ts'

/** Bytes of one particle's slot. */
const SLOT_BYTES = PARTICLE_FLOATS * 4
/** The byte a slot starts at in a pool's state. */
const slotAt = (slot: number) => PARTICLE_STATE_HEAD + slot * SLOT_BYTES

/** The words written for a window and its dispatch, and for a re-expression, kept: a reshape
 *  allocates nothing but the buffers it makes. */
const head = new Uint32Array(PARTICLE_STATE_HEAD / 4),
  groups = new Uint32Array(3),
  rows = new Float32Array(REFRAME_BYTES / 4),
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

/** Copies the newest `count` of the `born` births `from`'s ring of `was` slots holds into `into`'s of
 *  `now`, each from slot `birth mod was` to slot `birth mod now`, in runs neither ring wraps
 *  inside: three copies at most. */
function carry(
  encoder: GPUCommandEncoder,
  from: GPUBuffer,
  was: number,
  into: GPUBuffer,
  now: number,
  born: number,
  count: number,
) {
  for (let birth = born - count, left = count; left > 0;) {
    const source = birth % was,
      target = birth % now,
      run = Math.min(left, was - source, now - target)
    encoder.copyBufferToBuffer(from, slotAt(source), into, slotAt(target), run * SLOT_BYTES)
    birth += run
    left -= run
  }
}

/** `kept`'s state made again at `pool`'s capacity in `encoder`, the newest live particles that fit
 *  carried into it (`carry`), its window and dispatch written for them, its ring's next slot the
 *  one its next birth names; its sort's words and list, sized by the capacity, and every group
 *  that binds the state made again at their next use. */
function resizeState(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pool: ParticlePool,
  kept: PoolState,
) {
  const { ring, capacity: was } = kept,
    now = pool.capacity,
    count = Math.min(was, now, ring.born)
  writeWindow(ring.born, count, now, kept.vertices)
  const from = kept.state
  kept.state = stateBuffer(device, pool, head)
  carry(encoder, from, was, kept.state, now, ring.born, count)
  device.queue.writeBuffer(kept.args, 0, groups)
  ring.cursor = ring.born % now
  for (const gone of [from, kept.sortWords, kept.sortList]) if (gone) retire(device, gone)
  kept.sortWords = kept.sortList = undefined
  kept.sortGroup = kept.counter = kept.reframeGroup = undefined
  // The draw's group, made again at its next draw.
  kept.depth = undefined
}

/**
 * `kept` brought in `encoder` to `pool`'s capacity and births an image where the page changed them
 * (`ParticlePool.reshape`): its state made again for another capacity, the live particles carried
 * (`resizeState`); its partial windows for either; the step's and the bound's groups made again at
 * their next use. Run before the image steps or draws the pool.
 */
export function reshapeState(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  pool: ParticlePool,
  kept: PoolState,
) {
  const resized = kept.capacity !== pool.capacity
  if (!resized && kept.emitPerFrame === pool.emitPerFrame) return
  if (resized) resizeState(device, encoder, pool, kept)
  retire(device, kept.partials)
  kept.partials = partialsBuffer(device, pool)
  kept.capacity = pool.capacity
  kept.emitPerFrame = pool.emitPerFrame
  kept.group = undefined
  kept.generation = -1
}

/** Writes into `rows` the move `pool.reframe` as three rows of its turn, each with its shift. */
function writeRows(pool: ParticlePool) {
  const { turn, shift } = pool.reframe
  for (let axis = 0; axis < 3; axis++) {
    rotateByQuaternion(column, turn, +(axis === 0), +(axis === 1), +(axis === 2))
    for (let row = 0; row < 3; row++) rows[row * 4 + axis] = column[row]
  }
  for (let row = 0; row < 3; row++) rows[row * 4 + 3] = shift[row]
}

/** Readies `kept`'s re-expression where `pool`'s space switched since its last (`reframes`): the
 *  move's words written, its group made at the first; the move settled on the pool. Whether one is
 *  due: the image's pass then dispatches it first (`encodeReframes`). */
export function reframeState(buffers: PoolBuffers, pool: ParticlePool, kept: PoolState) {
  if (kept.reframes === pool.reframes) return false
  const { device, reframeLayout } = buffers
  writeRows(pool)
  kept.reframeWords ??= device.createBuffer({
    label: `${PARTICLES_PASS} reframe`,
    size: REFRAME_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  device.queue.writeBuffer(kept.reframeWords, 0, rows)
  kept.reframeGroup ??= device.createBindGroup({
    label: `${PARTICLES_PASS} reframe`,
    layout: reframeLayout,
    entries: sequentialEntries([{ buffer: kept.reframeWords }, { buffer: kept.state }]),
  })
  kept.reframes = pool.reframes
  settleFrame(pool.reframe)
  return true
}

/** The re-expressions of `states` in `computing`, ahead of their steps, each over the window its
 *  last `bound` wrote — the dispatch read by the GPU. Returns the dispatches. */
export function encodeReframes(
  computing: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  states: readonly PoolState[],
) {
  if (!states.length) return 0
  computing.setPipeline(pipeline)
  for (const kept of states) {
    computing.setBindGroup(0, kept.reframeGroup!)
    computing.dispatchWorkgroupsIndirect(kept.args, 0)
  }
  return states.length
}
