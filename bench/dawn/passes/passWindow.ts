// The bench timer's window: its query sets and slots, the stamps and the copies of them between buffers.
import { alignUp } from '../../../packages/math/src/scalar/integers.ts'
import type { createSlotMemory } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/slotMemory.ts'
import type { PassWork, TimedPass } from '../capture/frameGpu.ts'

/** Timestamps of one query set, two per pass: the most WebGPU lets a set hold. */
export const SET_SLOTS = 4096

/** The windows a timer keeps in turn: one, or two when frames are in flight together (`BENCH_FED`). */
export const RING = 2

/** Bytes a resolve's destination offset is a multiple of. */
export const RESOLVE_ALIGN = 256

/** A pass the engine timed itself: its two timestamps in the engine's query set `set`, at `begin`
 *  and `end`, copied at the close into the window's slots `at` and `at + 1`. */
export type Borrowed = { set: GPUQuerySet; begin: number; end: number; at: number }

/** A timestamp of the bench's: its window's query set and slot. */
export type Stamp = { set: GPUQuerySet; slot: number }

/** Where a window's slot `at` lies: its query set and its slot in it. */
export const stampOf = (window: Pick<Window, 'sets'>, at: number): Stamp => ({
  set: window.sets[Math.floor(at / SET_SLOTS)]!,
  slot: at % SET_SLOTS,
})

/** A buffer on `on` that `slots` timestamps are resolved into, copied into and read back from. */
export const resolveBuffer = (on: GPUDevice, slots: number) =>
  on.createBuffer({
    size: slots * 8,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  })

/** One window's timestamps and the passes they time; what its slots held when it was last read,
 *  and the number of the frame it times now. `sets`: its query sets, slot `at` of the window in set
 *  `at / SET_SLOTS` — one more taken when a frame's passes fill them (`take`), all kept for its
 *  later frames, never another window's: its slots then hold no stamp above its `floor` but its own
 *  frames'. `resolved`: where they are resolved, one after another, grown with them. `floor`: the
 *  greatest stamp the window has read back, ns — a slot at or below it holds no stamp of the frame
 *  now open (`readPasses`). */
export type Window = {
  sets: GPUQuerySet[]
  resolved: GPUBuffer
  slot: number
  engineTimed: boolean
  borrowed: Borrowed[]
  floor: bigint
  passes: ({ label: string; kind: TimedPass['kind']; at: number } & PassWork)[]
  memory: ReturnType<typeof createSlotMemory>
  frame: number
}

/** One timestamp to copy: slot `slot` of `set`, to byte `byte` of the destination. */
export type SlotCopy = { set: GPUQuerySet; slot: number; byte: number }

/** Encodes on `encoder` the copy of each of `copies` into `into`: each set's range of slots
 *  resolved once into a scratch buffer (`scratchOf`, at the bytes they take, each range at an
 *  offset a resolve takes), then each timestamp copied to its byte. */
export function copySlots(
  encoder: GPUCommandEncoder,
  copies: readonly SlotCopy[],
  into: GPUBuffer,
  scratchOf: (bytes: number) => GPUBuffer,
) {
  const ranges = new Map<GPUQuerySet, { low: number; high: number; base: number }>()
  for (const { set, slot } of copies) {
    const range = ranges.get(set)
    if (!range) ranges.set(set, { low: slot, high: slot + 1, base: 0 })
    else {
      range.low = Math.min(range.low, slot)
      range.high = Math.max(range.high, slot + 1)
    }
  }
  let bytes = 0
  for (const range of ranges.values()) {
    range.base = bytes
    bytes += alignUp((range.high - range.low) * 8, RESOLVE_ALIGN)
  }
  const scratch = scratchOf(bytes)
  for (const [set, { low, high, base }] of ranges)
    encoder.resolveQuerySet(set, low, high - low, scratch, base)
  for (const { set, slot, byte } of copies) {
    const { low, base } = ranges.get(set)!
    encoder.copyBufferToBuffer(scratch, base + (slot - low) * 8, into, byte, 8)
  }
}
