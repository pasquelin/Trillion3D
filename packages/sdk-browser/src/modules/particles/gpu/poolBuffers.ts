// A pool's place on the device (`webgpuParticles.ts`): made the first time it moves, in one of the
// renderer's arenas (`arenas.ts`) — a pool past what one binds refused by name —, its window emptied
// by the queue, given back with the pool.
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { settleFrame } from '../../../../../sdk-core/src/modules/particles/poolShape.ts'
import { DRAW_BYTES } from '../drawWords.ts'
import { DISC_VERTICES } from './particlesWgsl.ts'
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { ringOf } from './poolStep.ts'
import { giveRows, type PoolState } from './poolModules.ts'
import { slotsOf, type Arenas } from './arenas.ts'
import { headAt, memberArgsAt } from './arena.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'

/** Whether one arena binds `pool`, `most` slots at the most; a pool past it is told once, by name. */
export function bindsState(
  pool: ParticlePool,
  most: number,
  told: WeakSet<ParticlePool>,
  fail: (error: unknown) => void,
) {
  if (slotsOf(pool.capacity) <= most) return true
  if (!told.has(pool))
    fail(new Error(`PARTICLE_CAPACITY: ${pool.capacity} particles, past the device's binding`))
  told.add(pool)
  return false
}

/** A window of no slot — a disc's vertices, no instance, its first slot 0 —, and the dispatch of no
 *  workgroup that steps it; the window's vertices written by `writeEmptyWindow` before the queue
 *  copies it. */
const NO_WINDOW = Uint32Array.of(DISC_VERTICES, 0, 0, 0, 0, 0, 0, 0),
  NO_GROUPS = Uint32Array.of(0, 1, 1)

/** `pool`'s state `kept` holds no live particle: its count is 0, and any count of it in flight
 *  from before is no one's (`PoolState.epoch`, `poolCount.ts`). */
export function uncounted(pool: ParticlePool, kept: PoolState) {
  pool.alive = 0
  kept.epoch++
}

/** Writes by the queue `kept`'s window, `head` (`WINDOW_BYTES`), into its arena's state, and the
 *  dispatch `groups` that steps it into its arena's arguments, ahead of the image's steps and
 *  draw. */
export function queueWindow(
  device: GPUDevice,
  kept: PoolState,
  head: Uint32Array<ArrayBuffer>,
  groups: Uint32Array<ArrayBuffer>,
) {
  device.queue.writeBuffer(kept.arena.state, headAt(kept.member), head)
  device.queue.writeBuffer(kept.arena.args, memberArgsAt(kept.member), groups)
}

/** Writes `kept`'s window as one of no slot, by the queue: its vertices a particle — a mesh's
 *  corners, a disc's four — and no instance; and its dispatch as one of no workgroup. */
function writeEmptyWindow(device: GPUDevice, kept: PoolState) {
  NO_WINDOW[0] = kept.vertices
  queueWindow(device, kept, NO_WINDOW, NO_GROUPS)
}

/** Empties `pool`'s window, its state `kept`'s, by the queue, ahead of the image's steps and draw:
 *  no particle of it is stepped, drawn or counted again, its slots overwritten by the births to
 *  come. */
export function emptyWindow(device: GPUDevice, pool: ParticlePool, kept: PoolState) {
  uncounted(pool, kept)
  writeEmptyWindow(device, kept)
}

/** Gives `kept`'s place, its rows and its buffers back, retired on `device`: an image still open
 *  — one held for its display window — may name them. */
export function freeState(device: GPUDevice, arenas: Arenas, kept: PoolState) {
  giveRows(kept.arena, kept)
  arenas.leave(kept)
  for (const gone of [kept.draw, kept.sortWords, kept.sortList]) if (gone) retire(device, gone)
}

/** The one word bound where a pool has no sorted list: a storage binding is never empty. */
export const emptyBuffer = (device: GPUDevice) =>
  device.createBuffer({
    label: `${PARTICLES_PASS} empty`,
    size: 16,
    usage: GPUBufferUsage.STORAGE,
  })

/** `pool`'s state at its shape, placed among `arenas` — which bind it (`bindsState`) —, its window
 *  one of a disc's vertices and no instance, its draw's words, its ring at its start; a move of its
 *  frame still owed to particles it no longer holds settled (`ParticlePool.reframe`). Its modules
 *  are written by `refreshModules`. Every field is named here, in one order, a number one from the
 *  start: every state is one shape (docs/engine/rules-across-files.md, "No garbage in a frame"). */
export function makeState(device: GPUDevice, arenas: Arenas, pool: ParticlePool) {
  const { arena, member, slots } = arenas.place(pool.capacity)!
  const kept = {
    arena,
    member,
    slots,
    draw: device.createBuffer({
      label: `${PARTICLES_PASS} draw`,
      size: DRAW_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    drawn: undefined,
    depth: undefined,
    drawnOn: -1,
    curveRows: undefined,
    look: undefined,
    lookKey: '',
    ring: ringOf(pool),
    sortList: undefined,
    cornerRows: undefined,
    cornersOf: undefined,
    vertices: DISC_VERTICES,
    pictureOf: undefined,
    picture: undefined,
    capacity: pool.capacity,
    reframes: pool.reframes,
    sortWords: undefined,
    sortGroup: undefined,
    sortGroupAt: -1,
    sortGroupOn: -1,
    meshRows: undefined,
    meshOf: undefined,
    revision: -1,
    epoch: 0,
    stepModules: undefined,
    stepKey: '',
  } satisfies Record<keyof PoolState, unknown> as unknown as PoolState
  settleFrame(pool.reframe)
  writeEmptyWindow(device, kept)
  return kept
}
