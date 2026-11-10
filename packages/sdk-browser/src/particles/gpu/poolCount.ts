// The live particles of the pools a page counts (`ParticleHandle.alive`), as Niagara's GPU instance
// counts come back to the game thread a few frames late (`FNiagaraGPUInstanceCountManager`): after
// the image's steps, one dispatch a counted pool over its live window adds its live slots into the
// pool's word of one counts buffer, which is copied into a staging buffer of the engine's readback
// ring (`../../gpu/core/readbackRing.ts`) and read once the image is submitted. No image waits: when
// every staging buffer is in flight, the image counts nothing. A pool nobody counts costs nothing.
import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { createReadbackRing } from '../../gpu/core/readbackRing.ts'
import {
  computeBufferEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../gpu/core/computeBindings.ts'
import { createCheckedShaderModule } from '../../gpu/core/shaderModule.ts'
import { buildComputeStage } from '../../gpu/core/computeStages.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { STEP } from './stepLayout.ts'
import { countWgsl } from './stepWgsl.ts'
import type { PoolState } from './poolModules.ts'
import type { StepSlots } from './stepSlots.ts'

/** Count readbacks in flight at once: one an image, a few images late, never a wait. */
const IN_FLIGHT = 3

/** The counted pools of an image, kept from image to image: each one, its state, the restarts and
 *  the state's epoch it stood at (`PoolState.epoch`), and its last step's slot. */
type Counted = {
  pools: ParticlePool[]
  states: PoolState[]
  restarts: number[]
  epochs: number[]
  slots: number[]
}

const counted = (): Counted => ({ pools: [], states: [], restarts: [], epochs: [], slots: [] })

/** Whether the count of the `at`th pool of `read` is still its pool's: neither restarted nor known
 *  to hold no live particle since (`PoolState.epoch`). */
const current = (read: Counted, at: number) =>
  read.pools[at].restarts === read.restarts[at] && read.states[at].epoch === read.epochs[at]

/**
 * The pools' counts on `device`: `take` lists a counted pool stepped this image, its last step at
 * `slot`, and gives its word; `encode` runs the image's counts in `computing` after its steps;
 * `copy` clears nothing, copies the counts to a staging buffer once the pass ended, and `submitted`
 * maps it: each pool's `alive` comes back, unless it was restarted since, or known to hold no live
 * particle (its window emptied, every particle dead, its state given back). The pipeline
 * compiles in the background; until it lands nothing is counted.
 */
export function createPoolCounts(
  device: GPUDevice,
  slots: StepSlots,
  fail: (error: unknown) => void,
) {
  const layout = device.createBindGroupLayout({
    label: `${PARTICLES_PASS} count`,
    entries: [
      computeUniformEntry(0, { hasDynamicOffset: true, minBindingSize: STEP.words * 4 }),
      computeBufferEntry(1, 'read-only-storage'),
      computeBufferEntry(2, 'storage'),
    ],
  })
  let pipeline: GPUComputePipeline | undefined,
    words: GPUBuffer | undefined,
    taken = 0
  createCheckedShaderModule(device, countWgsl(), 'PARTICLES count')
    .then((module) =>
      buildComputeStage(device, [layout], module, 'count', undefined, `${PARTICLES_PASS} count`),
    )
    .then((made) => (pipeline = made))
    .catch(fail)
  // The lists of the images in flight, one more than the ring holds: a list is never reused while
  // its image's counts fly.
  const lists = Array.from({ length: IN_FLIGHT + 1 }, counted)
  let list = 0
  const ring = createReadbackRing<number>(
    device,
    { label: `${PARTICLES_PASS} counts`, bytes: 64, count: IN_FLIGHT },
    (mapped, _staging, tag) => {
      const read = lists[tag],
        values = new Uint32Array(mapped)
      for (let at = 0; at < read.pools.length; at++)
        if (current(read, at)) read.pools[at].alive = values[at]
    },
  )
  const now = () => lists[list]
  return {
    /** Whether this image can count: its pipeline landed and a staging buffer is free. */
    ready: () => !!pipeline && ring.available(),
    /** Starts the image's list. */
    begin() {
      const l = now()
      l.pools.length = l.states.length = l.restarts.length = l.epochs.length = l.slots.length = 0
    },
    /** Lists `pool`, its state `kept` and its last step's `slot`; returns its word. */
    take(pool: ParticlePool, kept: PoolState, slot: number) {
      const l = now()
      l.pools.push(pool)
      l.states.push(kept)
      l.restarts.push(pool.restarts)
      l.epochs.push(kept.epoch)
      l.slots.push(slot)
      return l.pools.length - 1
    },
    /** The counts' words, cleared ahead of the pass, made at the image's size. */
    clear(encoder: GPUCommandEncoder) {
      taken = now().pools.length
      if (!taken) return
      if (!words || words.size < taken * 4) {
        words?.destroy()
        words = device.createBuffer({
          label: `${PARTICLES_PASS} counts`,
          size: Math.max(64, taken * 4),
          usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        })
      }
      encoder.clearBuffer(words, 0, taken * 4)
    },
    /** The image's counts in `computing`, each pool's over its window. Returns the dispatches. */
    encode(computing: GPUComputePassEncoder, offsets: readonly number[][]) {
      const l = now()
      if (!taken || !pipeline) return 0
      computing.setPipeline(pipeline)
      for (let at = 0; at < taken; at++) {
        const kept = l.states[at]
        computing.setBindGroup(
          0,
          groupOf(device, layout, kept, slots, words!),
          offsets[l.slots[at]],
        )
        computing.dispatchWorkgroupsIndirect(kept.args, 0)
      }
      return taken
    },
    /** The counts copied for the processor, the pass ended. */
    copy(encoder: GPUCommandEncoder) {
      if (!taken) return
      const staging = ring.take(list, taken * 4)
      if (!staging) return
      encoder.copyBufferToBuffer(words!, 0, staging, 0, taken * 4)
      // The next image lists into the next list: this one flies with its copy.
      list = (list + 1) % lists.length
    },
    submitted: () => ring.submitted(),
    dispose() {
      ring.destroy()
      words?.destroy()
    },
  }
}

/** `kept`'s count group over the step slots and `words`, made again when either changed. */
function groupOf(
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  kept: PoolState,
  slots: StepSlots,
  words: GPUBuffer,
) {
  if (kept.counter && kept.counterOf === words && kept.counterAt === slots.generation)
    return kept.counter
  kept.counterOf = words
  kept.counterAt = slots.generation
  return (kept.counter = device.createBindGroup({
    label: `${PARTICLES_PASS} count`,
    layout,
    entries: sequentialEntries([
      { buffer: slots.buffer!, size: slots.size },
      { buffer: kept.state },
      { buffer: words },
    ]),
  }))
}
