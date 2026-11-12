// Every pass of every frame timed by the bench itself, by its label: a pass the engine does not
// time carries the bench's two timestamps, so the GPU time of the whole frame is read from the GPU
// — the union of its passes' spans, passes the GPU overlaps counted once — and never from a host
// clock a busy main thread would stretch. A pass the engine times keeps its own timestamps: a frame
// that holds one is marked, its total left out.
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { readPasses, type FrameGpu, type TimedPass } from './passSpans.ts'
import { attachmentBytes } from './passSizes.ts'
import { emptyWork, type PassWork } from './passWorkHooks.ts'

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

/** One window's timestamps and the passes they time. `floor`: the greatest stamp the window has read
 *  back, ns — a slot at or below it holds no stamp of the frame now open (`readPasses`). */
type Window = {
  set: GPUQuerySet
  resolved: GPUBuffer
  slot: number
  engineTimed: boolean
  floor: bigint
  passes: ({ label: string; kind: TimedPass['kind']; at: number } & PassWork)[]
}

/** The pass timer of one device; `quiet` runs the bench's own commands uncounted, `read` reads a
 *  window's resolved stamps back. */
export function createPassTimer(quiet: <T>(work: () => T) => T, read = readGpuBuffer) {
  let device: GPUDevice | null = null,
    ring: Window[] = [],
    next = 0,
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
          }))
        })
      current = ring[next++ % RING]
      current.slot = 0
      current.engineTimed = false
      current.passes.length = 0
      return current
    },
    /** Closes a window (the one open when none is named) once everything it encoded was submitted: reads its timestamps back. */
    async close(handle: Window | null = current): Promise<FrameGpu | null> {
      if (handle === current) current = null
      if (!device || !handle) return null
      const { set: s, resolved: from, slot: count, engineTimed, passes } = handle
      if (!count) return { passes: [], unionMs: 0, gapMs: 0, windowMs: 0, complete: !engineTimed }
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
      return readPasses(stamps, passes, !engineTimed, floor)
    },
  }
}
