// The live particles of the pools a page counts (`ParticleHandle.alive`), as Niagara's GPU instance
// counts come back to the game thread a few frames late (`FNiagaraGPUInstanceCountManager`): a
// counted pool's last step of the image adds its live slots into the pool's word of one counts
// buffer as it steps them (`Step.tally`, `stepWgsl.ts`), which is copied into a staging buffer of the
// engine's readback ring (`../../../gpu/core/readbackRing.ts`) and read once the image is submitted. No
// image waits: when every staging buffer is in flight, the image counts nothing. A pool nobody counts
// costs nothing.
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { createReadbackRing } from '../../../gpu/core/readbackRing.ts'
import { sizedBuffer } from '../../../gpu/core/sizedBuffer.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import type { PoolState } from './poolModules.ts'

/** Count readbacks in flight at once: one an image, a few images late, never a wait. */
const IN_FLIGHT = 3

/** The counted pools of an image, kept from image to image, the first `count` its own: each one,
 *  its state, and the restarts and the state's epoch it stood at (`PoolState.epoch`). Written in
 *  place, never emptied by its length (docs/engine/rules-across-files.md, "No garbage in a
 *  frame"); let go once its counts are read, or when it is started again (`release`). */
type Counted = {
  count: number
  readonly pools: ParticlePool[]
  readonly states: PoolState[]
  readonly restarts: number[]
  readonly epochs: number[]
}

const counted = (): Counted => ({ count: 0, pools: [], states: [], restarts: [], epochs: [] })

/** Whether the count of the `at`th pool of `read` is still its pool's: neither restarted nor known
 *  to hold no live particle since (`PoolState.epoch`). */
const current = (read: Counted, at: number) =>
  read.pools[at].restarts === read.restarts[at] && read.states[at].epoch === read.epochs[at]

/** Lets go of the pools and states `l` lists, its count 0: none given back is held by a list. */
function release(l: Counted) {
  ;(l.pools as unknown[]).fill(undefined, 0, l.count)
  ;(l.states as unknown[]).fill(undefined, 0, l.count)
  l.count = 0
}

/** Lists `pool` and its state `kept` in `l`, with the restarts and the epoch they stood at; returns
 *  its word. */
function listIn(l: Counted, pool: ParticlePool, kept: PoolState) {
  const at = l.count++
  l.pools[at] = pool
  l.states[at] = kept
  l.restarts[at] = pool.restarts
  l.epochs[at] = kept.epoch
  return at
}

/** The readback ring on `device` the counts come back through, the `tag`th of `lists` the pools its
 *  words are the counts of: each pool's `alive` set, unless its count is no longer its own
 *  (`current`), the list then let go. */
const countsRing = (device: GPUDevice, lists: readonly Counted[]) =>
  createReadbackRing<number>(
    device,
    { label: `${PARTICLES_PASS} counts`, bytes: 64, count: IN_FLIGHT },
    (mapped, _staging, tag) => {
      const read = lists[tag],
        values = new Uint32Array(mapped)
      for (let at = 0; at < read.count; at++)
        if (current(read, at)) read.pools[at].alive = values[at]
      release(read)
    },
  )

/**
 * The pools' counts on `device`: `take` lists a counted pool stepped this image and gives its word,
 * which its last step tallies into; `clear` clears the image's words ahead of its pass, the words
 * made at its size — every step group binds them (`words`) —; `copy` copies them to a staging
 * buffer once the pass ended, and `submitted` maps it: each pool's `alive` comes back, unless it was
 * restarted since, or known to hold no live particle (its window emptied, every particle dead, its
 * state given back).
 */
export function createPoolCounts(device: GPUDevice) {
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST
  let words = sizedBuffer(device, undefined, 64, usage, `${PARTICLES_PASS} counts`),
    taken = 0,
    list = 0
  // The lists of the images in flight, one more than the ring holds: a list is never reused while
  // its image's counts fly.
  const lists = Array.from({ length: IN_FLIGHT + 1 }, counted),
    ring = countsRing(device, lists)
  return {
    /** Whether this image can count: a staging buffer is free. */
    ready: () => ring.available(),
    /** The counts' words every step group binds. */
    get words() {
      return words
    },
    /** Starts the image's list, what it held let go: an image that copied no counts left it. */
    begin() {
      release(lists[list])
    },
    /** Lists `pool` and its state `kept`; returns its word. */
    take: (pool: ParticlePool, kept: PoolState) => listIn(lists[list], pool, kept),
    /** The counts' words, made at the image's size, cleared ahead of the pass. */
    clear(encoder: GPUCommandEncoder) {
      taken = lists[list].count
      if (!taken) return
      words = sizedBuffer(device, words, taken * 4, usage, words.label)
      encoder.clearBuffer(words, 0, taken * 4)
    },
    /** The counts copied for the processor, the pass ended. */
    copy(encoder: GPUCommandEncoder) {
      if (!taken) return
      const staging = ring.take(list, taken * 4)
      if (!staging) return
      encoder.copyBufferToBuffer(words, 0, staging, 0, taken * 4)
      // The next image lists into the next list: this one flies with its copy.
      list = (list + 1) % lists.length
    },
    submitted: () => ring.submitted(),
    /** Gives the ring and the words back, retired: an image still open may name them. */
    dispose() {
      ring.destroy()
      retire(device, words)
    },
  }
}
