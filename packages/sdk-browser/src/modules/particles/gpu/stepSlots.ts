// The words of every step an image takes, every pool's, in one buffer read at dynamic offsets
// (`webgpuParticles.ts`): each arena's rounds — their sets' heads, their entries, their sights —,
// each sort's and each re-expression's, one write a frame, however many pools and steps — a pool's
// warm-up takes as many entries as steps —, and the groups that bind it made again only when it
// grows.
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { uniformSlots } from '../../../session/memory/pools.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { STEP } from './stepLayout.ts'
import type { StepTarget } from './stepWords.ts'
import { uniformBuffer } from '../../../gpu/core/uniformBlock.ts'

/** Slots the buffer starts with: a dozen pools stepping once. */
const FIRST_SLOTS = 16

/**
 * The image's step slots on `device`: `reserve(n)` makes room for slot `n`'s words (the processor's
 * copy doubled when it is full, its words kept), `send(n, past)` writes the first `n` slots to the
 * GPU in one write — the buffer made again at the processor's size, `past` bytes beyond, when it
 * grew, `generation` then counting one more: every group that binds `buffer` is made again. A
 * binding of `past` bytes at most from a slot's offset stays within it, the arenas' runs of entries
 * bound as storage. `offset(n)` is slot `n`'s dynamic offset, one array a slot, kept.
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
    get buffer() {
      return made
    },
    get generation() {
      return generation
    },
    /** Writes slots `0` to `n − 1` to the GPU, `past` bytes held beyond them; none, nothing. */
    send(n: number, past: number) {
      if (!n) return
      if (!made || made.size < count * slots.stride + past) {
        // An encoder not yet submitted may name it: destroyed after the frame's submit.
        if (made) retire(device, made)
        made = uniformBuffer(
          device,
          `${PARTICLES_PASS} steps`,
          count * slots.stride + past,
          GPUBufferUsage.STORAGE,
        )
        generation++
      }
      device.queue.writeBuffer(made, 0, floats.buffer, 0, n * slots.stride)
    },
    /** Gives the steps' buffer back, retired: an image still open may name it. */
    dispose: () => made && retire(device, made),
  }
}

export type StepSlots = ReturnType<typeof createStepSlots>
