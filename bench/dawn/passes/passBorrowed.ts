// What the bench reads of a window's stamps beside the engine's own: the engine's timestamps copied
// into the window, a slot a pass the driver skipped left stale, a pass that wrote one stamp of two.
import {
  type Stale,
  type createSlotMemory,
} from '../../../packages/sdk-browser/src/diagnostic/time/gpu/slotMemory.ts'
import type { NotWhole } from '../capture/frameGpu.ts'
import { type Borrowed, copySlots, type Window } from './passWindow.ts'

/** `stamps` with each timestamp no pass of this frame wrote set to zero, the mark `readPasses`
 *  reads as none: a pass the driver skipped (an empty one) leaves its slots holding what the
 *  window's last frame wrote there, a time of no pass of this frame — the engine's rule
 *  (`slotMemory.ts`): a slot's value compared with what the window read there, never placed on the
 *  clock, whose stamps need not rise from one submission to the next (Dawn's on a Metal GPU came
 *  back below what the window read two frames before). Every slot is shown to `stale`, which keeps
 *  what it now holds, but those of `borrowed`: copied in from the engine's sets, whose own memory reads them
 *  (`borrowedStale`), while the window's slot holds still what the bench's last pass there wrote. */
export function unwrittenAsZero(
  stamps: BigInt64Array,
  stale: Stale,
  borrowed: readonly Borrowed[],
) {
  const engines = new Set(borrowed.flatMap(({ at }) => [at, at + 1]))
  for (let slot = 0; slot < stamps.length; slot++)
    if (!engines.has(slot) && stale(slot, stamps[slot]!)) stamps[slot] = 0n
  return stamps
}

/** The label of the first pass of `passes` that encoded direct work and holds one timestamp of this
 *  frame and not the other in `stamps` (`unwrittenAsZero`'s), none where none does: it ran, its
 *  time is unknown, and the frame's union is no more than a lower bound — the engine's `invalid`
 *  pair (`sample.ts`). A pass of indirect work alone (indirect calls or render bundles,
 *  `PassWork.indirect`) may have run nothing: it reads `unknown`
 *  (`readPasses`) and voids nothing, as when it wrote neither stamp; one that encoded nothing reads
 *  zero. So a pass empty every frame never voids every frame. */
function halfWritten(stamps: BigInt64Array, passes: Window['passes']) {
  const half = ({ at, calls }: Window['passes'][number]) =>
    calls > 0 && (stamps[at] === 0n) !== (stamps[at + 1] === 0n)
  return passes.find(half)?.label
}

/** A frame that holds a pass the engine timed whose timestamps the bench could not read: one it
 *  gave fewer than two, or a copy the device refused — a query set the engine let go before the
 *  close (`FrameGpu.notWhole`). */
export const ENGINE: NotWhole = { cause: 'engine' }

/**
 * Submits on `device` the copy of each pass's timestamps the engine wrote in its own query sets
 * into `into`, the window's resolved buffer, at the pass's slots, after the window's own resolve
 * that wrote them first (`copySlots`). A submission of its own, under an error scope: a set the
 * engine let go meanwhile refuses it alone, the bench's own stamps read still. Resolves to the
 * error it met, `null` with none.
 */
export function copyBorrowed(
  device: GPUDevice,
  borrowed: readonly Borrowed[],
  into: GPUBuffer,
  scratchOf: (bytes: number) => GPUBuffer,
) {
  device.pushErrorScope('validation')
  const encoder = device.createCommandEncoder({ label: 'bench timestamps of the engine' })
  copySlots(
    encoder,
    borrowed.flatMap(({ set, begin, end, at }) => [
      { set, slot: begin, byte: at * 8 },
      { set, slot: end, byte: (at + 1) * 8 },
    ]),
    into,
    scratchOf,
  )
  device.queue.submit([encoder.finish()])
  return device.popErrorScope()
}

/** The window's slots that hold a timestamp of the engine's own sets that set's slot already held
 *  when the bench last read it (`slotMemory.ts`, the engine's rule): a pass the driver skipped. Read
 *  on the stamps as they came back, each set's memory told this frame's values. */
export function borrowedStale(
  stamps: BigInt64Array,
  borrowed: readonly Borrowed[],
  frame: number,
  memoryOf: (set: GPUQuerySet) => ReturnType<typeof createSlotMemory>,
) {
  const stale: number[] = []
  const readers = new Map<GPUQuerySet, Stale>()
  for (const { set, begin, end, at } of borrowed) {
    let reader = readers.get(set)
    if (!reader) readers.set(set, (reader = memoryOf(set).read(frame)))
    if (reader(begin, stamps[at]!)) stale.push(at)
    if (reader(end, stamps[at + 1]!)) stale.push(at + 1)
  }
  return stale
}

/** Why the frame `stamps` time is not whole (`NotWhole`), `null` when it is. */
export function notWholeOf(
  engineTimed: boolean,
  stamps: BigInt64Array,
  passes: Window['passes'],
): NotWhole | null {
  if (engineTimed) return ENGINE
  const pass = halfWritten(stamps, passes)
  return pass === undefined ? null : { cause: 'half', pass }
}
