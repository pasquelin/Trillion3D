// A pool's buffers on the device (`webgpuParticles.ts`): made the first time it moves, as large as
// the device binds — a pool past it refused by name —, its window emptied by the queue, given back
// with the pool.
import { PARTICLE_FLOATS, type ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { DRAW_FLOATS } from '../drawWords.ts'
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
  ].forEach((gone) => gone?.destroy())

/** The one word every pool binds where it has no curves' table or no mesh: a storage binding is
 *  never empty. */
export const emptyBuffer = (device: GPUDevice) =>
  device.createBuffer({
    label: `${PARTICLES_PASS} empty`,
    size: 16,
    usage: GPUBufferUsage.STORAGE,
  })

/** `pool`'s buffers: its modules' words, state — a disc's vertices and no instance until the first
 *  window is written —, draw words, partial windows (the window's workgroups, then the births') and
 *  window dispatch — no workgroup until then —, and its ring at its start. Its modules' tables and
 *  groups are made by `refreshModules` and `stepGroups`. */
export function makeState(device: GPUDevice, pool: ParticlePool): PoolState {
  const { STORAGE, UNIFORM, COPY_DST, INDIRECT } = GPUBufferUsage
  const buffer = (name: string, size: number, usage: number, words?: number[]) => {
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
  const params = buffer('params', PARAMS.words * 4, UNIFORM | COPY_DST),
    state = buffer('state', stateBytes(pool), STORAGE | INDIRECT | COPY_DST, [DISC_VERTICES]),
    draw = buffer('draw', DRAW_FLOATS * 4, UNIFORM | COPY_DST),
    partials = buffer(
      'partials',
      (particleGroups(pool.capacity) + particleGroups(pool.emitPerFrame)) * PARTICLE_PARTIAL_BYTES,
      STORAGE,
    ),
    args = buffer('window dispatch', PARTICLE_ARGS_BYTES, STORAGE | INDIRECT | COPY_DST, [0, 1, 1])
  const ring = ringOf(pool)
  return {
    params,
    state,
    draw,
    partials,
    args,
    ring,
    revision: -1,
    generation: -1,
    epoch: 0,
    pictureOf: undefined,
    picture: undefined,
    vertices: DISC_VERTICES,
  } as PoolState
}
