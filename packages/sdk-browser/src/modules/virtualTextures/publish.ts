import type { WebgpuTileAtlas } from '../../materials/virtual/atlas/atlasTypes.ts'
import type { WebgpuTileFeedback } from '../../materials/virtual/feedback.ts'
import { createWebgpuTileReduce } from './reduce.ts'
import type { LandingGate } from '../../lighting/deferred/compileLedger.ts'
import { createTileEvictions } from '../../materials/virtual/evictSort.ts'

/**
 * What an image's feedback leaves with: the target where its pixels posted their requests — when a
 * pass wrote it — reduced to counters for the phase, the place each asked tile's entry names
 * stamped at the clock (`../../materials/virtual/stampWgsl.ts`), the lane pools short of free places ranked on those
 * stamps (`../../materials/virtual/evictSort.ts`), and the list and the queues copied to one readback. The clock advances
 * one an image: an arrival flushed before it is used at it (`../../materials/virtual/slotUse.ts`).
 */
export function createTilePublish(
  device: GPUDevice,
  feedback: WebgpuTileFeedback,
  atlases: readonly WebgpuTileAtlas[],
  /** The clock every seat on the pages stamps at (`../../materials/virtual/streamer/residency.ts`): a place read by
   *  any of their images is read at it. */
  stamp = { clock: 1, atlases },
) {
  const reduce = createWebgpuTileReduce(device)
  const evictions = createTileEvictions(device)
  return {
    /** The clock the next image stamps at. */
    get clock() {
      return stamp.clock
    },
    publish(
      encoder: GPUCommandEncoder,
      target: GPUTextureView | undefined,
      size: [number, number],
      every: boolean,
      gate: LandingGate,
    ) {
      // The reduction and its gather stamp the places the ranking and the readback follow: none
      // runs, nor the clock moves, while one is not compiled (swapped in, no frame held).
      if (target && !reduce.ready(gate)) return
      if (target) reduce.encode(encoder, target, feedback, size, feedback.phaseWord(every), stamp)
      // A queue rides the feedback's readback: none is cut when no buffer is free to carry it.
      const cut = feedback.available()
        ? evictions.encode(encoder, atlases, stamp.clock, target !== undefined)
        : undefined
      feedback.encode(encoder, cut)
      stamp.clock++
    },
    destroy() {
      reduce.destroy()
      evictions.destroy()
    },
  }
}
