// Every pass of every frame timed by the bench itself, by its label: a pass the engine does not
// time carries the bench's two timestamps, so the GPU time of the whole frame is read from the GPU
// — the union of its passes' spans, passes the GPU overlaps counted once — and never from a host
// clock a busy main thread would stretch. A pass the engine times keeps its own timestamps: a frame
// that holds one is marked, its total left out. So is a frame where a pass that encoded direct work
// wrote one of its two timestamps and not the other (`halfWritten`): that frame alone, named by it.
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import {
  createSlotMemory,
  type Stale,
} from '../../../packages/sdk-browser/src/diagnostic/time/gpu/slotMemory.ts'
import type { FrameGpu, NotWhole, PassWork, TimedPass } from '../capture/frameGpu.ts'
import { readPasses } from './passSpans.ts'
import { attachmentBytes } from './passSizes.ts'
import { emptyWork } from './passWorkHooks.ts'

/** Timestamps of one frame: two per pass. */
const CAPACITY = 4096

/** What a render pass stores in its attachments, and how many it cannot size (`attachmentBytes`). */
function attachments(kind: TimedPass['kind'], descriptor: unknown) {
  if (kind !== 'render') return { attachBytes: 0, unsized: 0 }
  const [attachBytes, unsized] = attachmentBytes(descriptor as GPURenderPassDescriptor)
  return { attachBytes, unsized }
}

/** The windows a timer keeps in turn: one, or two when frames are in flight together (`BENCH_FED`). */
const RING = 2

/** One window's timestamps and the passes they time; what its slots held when it was last read,
 *  and the number of the frame it times now. `floor`: the greatest stamp the window has read back,
 *  ns — a slot at or below it holds no stamp of the frame now open (`readPasses`). */
type Window = {
  set: GPUQuerySet
  resolved: GPUBuffer
  slot: number
  engineTimed: boolean
  floor: bigint
  passes: ({ label: string; kind: TimedPass['kind']; at: number } & PassWork)[]
  memory: ReturnType<typeof createSlotMemory>
  frame: number
}

/** `stamps` with each timestamp no pass of this frame wrote set to zero, the mark `readPasses`
 *  reads as none: a pass the driver skipped (an empty one) leaves its slots holding what the
 *  window's last frame wrote there, a time of no pass of this frame — the engine's rule
 *  (`slotMemory.ts`) —, and a stamp at or below `floor` (ns, the window's greatest read before) is
 *  an earlier frame's. Every slot is shown to `stale`, which keeps what it now holds. */
function unwrittenAsZero(stamps: BigInt64Array, stale: Stale, floor: bigint) {
  for (let slot = 0; slot < stamps.length; slot++)
    if (stale(slot, stamps[slot]!) || stamps[slot]! <= floor) stamps[slot] = 0n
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

/** A frame that holds a pass the engine timed (`FrameGpu.notWhole`). */
const ENGINE: NotWhole = { cause: 'engine' }

/** Why the frame `stamps` time is not whole (`NotWhole`), `null` when it is. */
function notWholeOf(
  engineTimed: boolean,
  stamps: BigInt64Array,
  passes: Window['passes'],
): NotWhole | null {
  if (engineTimed) return ENGINE
  const pass = halfWritten(stamps, passes)
  return pass === undefined ? null : { cause: 'half', pass }
}

/** The pass timer of one device; `quiet` runs the bench's own commands uncounted, `read` reads a
 *  window's resolved stamps back. */
export function createPassTimer(quiet: <T>(work: () => T) => T, read = readGpuBuffer) {
  let device: GPUDevice | null = null,
    ring: Window[] = [],
    next = 0,
    opened = 0,
    current: Window | null = null
  /** The pass encoders being tallied, by the record of the pass they run. */
  const records = new WeakMap<object, PassWork>()
  const labels = new WeakMap<object, string>()
  return {
    /** The descriptor a pass begins with: the engine's own, with the bench's timestamps added
     *  when it carries none — a copy, so a descriptor the engine keeps is never changed. */
    wrap<D extends GPURenderPassDescriptor | GPUComputePassDescriptor | undefined>(
      kind: TimedPass['kind'],
      descriptor: D,
      encoderLabel: string,
    ): D {
      if (!current) return descriptor
      const { set, passes } = current
      if (descriptor?.timestampWrites) {
        current.engineTimed = true
        return descriptor
      }
      if (current.slot + 2 > CAPACITY) return descriptor
      const at = current.slot
      current.slot += 2
      passes.push({
        label: descriptor?.label || encoderLabel || `(${kind} pass)`,
        kind,
        at,
        ...emptyWork(),
        batches: 1,
        ...attachments(kind, descriptor),
      })
      const timestampWrites = {
        querySet: set,
        beginningOfPassWriteIndex: at,
        endOfPassWriteIndex: at + 1,
      }
      return { ...descriptor, timestampWrites } as D
    },
    /** How many passes this window holds. */
    size: () => current?.passes.length ?? 0,
    /** The pass encoder just made for the descriptor `wrap` answered: its calls are tallied. */
    watch(pass: object, wrapped: boolean) {
      if (!wrapped) return
      if (!current) return
      records.set(pass, current.passes[current.passes.length - 1])
      labels.set(pass, current.passes[current.passes.length - 1].label)
    },
    /** The work record of a pass this timer follows. */
    recordOf: (pass: object) => records.get(pass),
    /** The label a followed pass was begun with. */
    labelOf: (pass: object) => labels.get(pass),
    /** Opens a frame's window on `on`, the device the engine draws with: the next of the ring's
     *  windows, which the handle names for its `close`. A window is reused once the frame before
     *  last has been closed: every stamp written since lies above what that close read (`floor`). */
    open(on: GPUDevice) {
      if (device !== on)
        quiet(() => {
          device = on
          ring = Array.from({ length: RING }, () => ({
            set: on.createQuerySet({ type: 'timestamp', count: CAPACITY }),
            resolved: on.createBuffer({
              size: CAPACITY * 8,
              usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
            }),
            slot: 0,
            engineTimed: false,
            floor: 0n,
            passes: [],
            memory: createSlotMemory(CAPACITY),
            frame: 0,
          }))
        })
      current = ring[next++ % RING]
      current.slot = 0
      current.engineTimed = false
      current.passes.length = 0
      current.frame = ++opened
      return current
    },
    /** Closes a window (the one open when none is named) once everything it encoded was submitted: reads its timestamps back. */
    async close(handle: Window | null = current): Promise<FrameGpu | null> {
      if (handle === current) current = null
      if (!device || !handle) return null
      const { set: s, resolved: from, slot: count, engineTimed, passes, memory, frame } = handle
      if (!count) return readPasses([], [], engineTimed ? ENGINE : null)
      const on = device
      const stamps = new BigInt64Array(
        (await quiet(() => {
          const encoder = on.createCommandEncoder({ label: 'bench timestamps' })
          encoder.resolveQuerySet(s, 0, count, from, 0)
          on.queue.submit([encoder.finish()])
          return read(on, from, count * 8)
        }))!.buffer,
      )
      const floor = handle.floor
      for (const stamp of stamps) if (stamp > handle.floor) handle.floor = stamp
      const written = unwrittenAsZero(stamps, memory.read(frame), floor)
      return readPasses(written, passes, notWholeOf(engineTimed, written, passes), floor)
    },
  }
}
