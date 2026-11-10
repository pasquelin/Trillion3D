// A pool's buffers on the device (`webgpuParticles.ts`): made the first time it moves, as large as
// the device binds — a pool past it refused by name —, its window emptied by the queue, given back
// with the pool.
import { PARTICLE_FLOATS, type ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { settleFrame } from '../../../../sdk-core/src/fluids/poolShape.ts'
import { DRAW_BYTES } from '../drawWords.ts'
import {
  DISC_VERTICES,
  particleGroups,
  PARTICLE_ARGS_BYTES,
  PARTICLE_PARTIAL_BYTES,
  PARTICLE_STATE_HEAD,
} from './particlesWgsl.ts'
import { PARAMS } from './stepLayout.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { ringOf } from './poolStep.ts'
import type { PoolState } from './poolModules.ts'

/** Bytes of `pool`'s state: the window the draw reads its arguments from, then its slots. */
const stateBytes = (pool: ParticlePool) => PARTICLE_STATE_HEAD + pool.capacity * PARTICLE_FLOATS * 4

/** A buffer of `size` bytes on `device`, labelled `name`, its first words `words` where given. */
function bufferOf(
  device: GPUDevice,
  name: string,
  size: number,
  usage: number,
  words?: ArrayLike<number>,
) {
  const made = device.createBuffer({
    label: `${PARTICLES_PASS} ${name}`,
    size,
    usage,
    mappedAtCreation: !!words,
  })
  if (words) {
    new Uint32Array(made.getMappedRange(0, words.length * 4)).set(words)
    made.unmap()
  }
  return made
}

/** `pool`'s state at its capacity, its window's head `head` (`PARTICLE_STATE_HEAD`): read by the
 *  step and the draw, copied from where the pool is given another capacity (`poolReshape.ts`). */
export const stateBuffer = (device: GPUDevice, pool: ParticlePool, head: ArrayLike<number>) => {
  const { STORAGE, INDIRECT, COPY_SRC, COPY_DST } = GPUBufferUsage
  return bufferOf(device, 'state', stateBytes(pool), STORAGE | INDIRECT | COPY_SRC | COPY_DST, head)
}

/** `pool`'s partial windows: its window's workgroups, then its births'. */
export const partialsBuffer = (device: GPUDevice, pool: ParticlePool) =>
  bufferOf(
    device,
    'partials',
    (particleGroups(pool.capacity) + particleGroups(pool.emitPerFrame)) * PARTICLE_PARTIAL_BYTES,
    GPUBufferUsage.STORAGE,
  )

/** Whether the device binds `pool`'s state, `most` bytes at the most; a pool it does not is told
 *  once, by name. */
export function bindsState(
  pool: ParticlePool,
  most: number,
  told: WeakSet<ParticlePool>,
  fail: (error: unknown) => void,
) {
  if (stateBytes(pool) <= most) return true
  if (!told.has(pool))
    fail(new Error(`PARTICLE_CAPACITY: ${pool.capacity} particles, past the device's binding`))
  told.add(pool)
  return false
}

/** A window of no slot, and the dispatch of no workgroup that steps it. */
const NO_WINDOW = Uint32Array.of(DISC_VERTICES, 0, 0, 0, 0, 0, 0, 0),
  NO_GROUPS = Uint32Array.of(0, 1, 1)

/** `pool`'s state `kept` holds no live particle: its count is 0, and any count of it in flight
 *  from before is no one's (`PoolState.epoch`, `poolCount.ts`). */
export function uncounted(pool: ParticlePool, kept: PoolState) {
  pool.alive = 0
  kept.epoch++
}

/** Empties `pool`'s window, its state `kept`'s, by the queue, ahead of the image's steps and draw:
 *  no particle of it is stepped, drawn or counted again, its slots overwritten by the births to
 *  come. */
export function emptyWindow(device: GPUDevice, pool: ParticlePool, kept: PoolState) {
  uncounted(pool, kept)
  // A mesh's corners a particle, a disc's four.
  NO_WINDOW[0] = kept.vertices
  device.queue.writeBuffer(kept.state, 0, NO_WINDOW)
  device.queue.writeBuffer(kept.args, 0, NO_GROUPS)
}

/** Gives `kept`'s buffers back. */
export const freeState = (kept: PoolState) =>
  [
    kept.params,
    kept.state,
    kept.draw,
    kept.partials,
    kept.args,
    kept.curves,
    kept.mesh,
    kept.sortWords,
    kept.sortList,
    kept.corners,
    kept.reframeWords,
  ].forEach((gone) => gone?.destroy())

/** The one word every pool binds where it has no curves' table or no mesh: a storage binding is
 *  never empty. */
export const emptyBuffer = (device: GPUDevice) =>
  device.createBuffer({
    label: `${PARTICLES_PASS} empty`,
    size: 16,
    usage: GPUBufferUsage.STORAGE,
  })

/** `pool`'s buffers at its shape: its modules' words, state — a disc's vertices and no instance
 *  until the first window is written —, draw words, partial windows (the window's workgroups, then
 *  the births') and window dispatch — no workgroup until then —, and its ring at its start; a move
 *  of its frame still owed to particles it no longer holds settled (`ParticlePool.reframe`). Its
 *  modules' tables and groups are made by `refreshModules` and `stepGroups`. */
export function makeState(device: GPUDevice, pool: ParticlePool): PoolState {
  const { STORAGE, UNIFORM, COPY_DST, INDIRECT } = GPUBufferUsage
  const params = bufferOf(device, 'params', PARAMS.words * 4, UNIFORM | COPY_DST),
    state = stateBuffer(device, pool, [DISC_VERTICES]),
    draw = bufferOf(device, 'draw', DRAW_BYTES, UNIFORM | COPY_DST),
    partials = partialsBuffer(device, pool),
    args = bufferOf(
      device,
      'window dispatch',
      PARTICLE_ARGS_BYTES,
      STORAGE | INDIRECT | COPY_DST,
      [0, 1, 1],
    )
  const ring = ringOf(pool)
  settleFrame(pool.reframe)
  return {
    params,
    state,
    draw,
    partials,
    args,
    ring,
    capacity: pool.capacity,
    emitPerFrame: pool.emitPerFrame,
    reframes: pool.reframes,
    revision: -1,
    generation: -1,
    epoch: 0,
    pictureOf: undefined,
    picture: undefined,
    vertices: DISC_VERTICES,
  } as PoolState
}
