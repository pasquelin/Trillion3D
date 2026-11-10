// The step words of every step an image takes, every pool's, in one uniform buffer read at dynamic
// offsets (`webgpuParticles.ts`): one write a frame, however many pools and steps — a pool's warm-up
// takes as many slots as steps —, and the groups that bind it made again only when it grows.
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { uniformSlots } from '../../session/memory/pools.ts'
import { STEP } from './stepLayout.ts'
import type { StepTarget } from './stepWords.ts'

/** Slots the buffer starts with: a dozen pools stepping once. */
const FIRST_SLOTS = 16

/**
 * The image's step slots on `device`: `reserve(n)` makes room for slot `n`'s words (the processor's
 * copy doubled when it is full, its words kept), `send(n)` writes the first `n` slots to the GPU in
 * one write — the buffer made again at the processor's size when it grew, `generation` then
 * counting one more: every group that binds `buffer` is made again. `offset(n)` is slot `n`'s
 * dynamic offset, one array a slot, kept.
 */
export function createStepSlots(device: GPUDevice) {
  const slots = uniformSlots(device.limits, 0, STEP.words, true)
  const stride = slots.strideWords
  let count = 0,
    floats = new Float32Array(0),
    target: StepTarget = { floats, uints: new Uint32Array(0) },
    made: GPUBuffer | undefined,
    generation = 0
  const grow = (least: number) => {
    count = Math.max(FIRST_SLOTS, count * 2, least)
    const next = new Float32Array(count * stride)
    next.set(floats)
    floats = next
    target = { floats, uints: new Uint32Array(floats.buffer) }
  }
  return {
    /** The words of slot `n` start at `base(n)` in `target`, made room for. */
    reserve(n: number) {
      if (n >= count) grow(n + 1)
      return target
    },
    base: (n: number) => n * stride,
    offset: (n: number) => slots.offset(n),
    /** The bytes one slot's struct holds: the size every group binds the buffer with. */
    size: STEP.words * 4,
    get buffer() {
      return made
    },
    get generation() {
      return generation
    },
    /** Writes slots `0` to `n − 1` to the GPU; none, nothing. */
    send(n: number) {
      if (!n) return
      if (!made || made.size < count * slots.stride) {
        made?.destroy()
        made = device.createBuffer({
          label: `${PARTICLES_PASS} steps`,
          size: count * slots.stride,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        })
        generation++
      }
      device.queue.writeBuffer(made, 0, floats.buffer, 0, n * slots.stride)
    },
    dispose: () => made?.destroy(),
  }
}

export type StepSlots = ReturnType<typeof createStepSlots>
