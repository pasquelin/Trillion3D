// Every pass of every frame timed by the bench itself, by its label: a pass the engine does not
// time carries the bench's two timestamps, so the GPU time of the whole frame is read from the GPU
// — the union of its passes' spans, passes the GPU overlaps counted once — and never from a host
// clock a busy main thread would stretch. A pass the engine times keeps its own timestamps, which
// the bench reads from the engine's query set into its own slots (`copyBorrowed`): a world whose
// render scale is steered has every image timed by the engine (`controllerEvery`,
// `packages/sdk-browser/src/frame/prepare/timing.ts`), and its frames are read whole as any other.
// A frame of any number of passes is timed whole: its window takes one more query set each time its
// sets are full (`Window.sets`). A frame is marked, its total left out, where a pass the engine timed
// could not be read (`ENGINE`), or where a pass that encoded direct work wrote one of its two
// timestamps and not the other (`halfWritten`): that frame alone, named by it.
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { createSlotMemory } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/slotMemory.ts'
import type { FrameGpu, TimedPass } from '../capture/frameGpu.ts'
import { readPasses } from './passSpans.ts'
import { attachmentBytes } from './passSizes.ts'
import { emptyWork } from './passWorkHooks.ts'
import { borrowedStale, copyBorrowed, ENGINE, notWholeOf, unwrittenAsZero } from './passBorrowed.ts'
import { createLending } from './passLending.ts'
import { RING, resolveBuffer, SET_SLOTS, stampOf, type Window } from './passWindow.ts'

/** What a render pass stores in its attachments, and how many it cannot size (`attachmentBytes`). */
function attachments(kind: TimedPass['kind'], descriptor: unknown) {
  if (kind !== 'render') return { attachBytes: 0, unsized: 0 }
  const [attachBytes, unsized] = attachmentBytes(descriptor as GPURenderPassDescriptor)
  return { attachBytes, unsized }
}

/** The pass timer of one device; `quiet` runs the bench's own commands uncounted, `read` reads a
 *  window's resolved stamps back. */
export function createPassTimer(quiet: <T>(work: () => T) => T, read = readGpuBuffer) {
  let device: GPUDevice | null = null,
    ring: Window[] = [],
    next = 0,
    opened = 0,
    current: Window | null = null,
    /** Where the engine's timestamps are resolved before their copy (`copyBorrowed`), grown as
     *  they need. */
    scratch: GPUBuffer | null = null
  /** The pass encoders being tallied, by the record of the pass they run, and the query set its
   *  slots are in. */
  const records = new WeakMap<object, Window['passes'][number]>()
  const labels = new WeakMap<object, string>()
  const windows = new WeakMap<object, Window>()
  const lending = createLending(quiet, () => device, records, windows)
  /** What each of the engine's query sets held when the bench last read it. */
  const engineSlots = new WeakMap<GPUQuerySet, ReturnType<typeof createSlotMemory>>()
  const memoryOf = (set: GPUQuerySet) => {
    let memory = engineSlots.get(set)
    if (!memory) engineSlots.set(set, (memory = createSlotMemory(set.count)))
    return memory
  }
  const scratchOf = (on: GPUDevice, bytes: number) => {
    if (scratch && scratch.size >= bytes) return scratch
    // The one it replaces was taken only by submissions already made: the device keeps it for them.
    scratch?.destroy()
    return (scratch = on.createBuffer({
      label: 'bench timestamps of the engine',
      size: bytes,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    }))
  }
  /** One more query set for `window`, whose sets are all taken, on `on`: its resolve buffer and
   *  memory grown to them all. The buffer it replaces was taken only by submissions already made
   *  (`close`): the device keeps it for them. */
  const grow = (window: Window, on: GPUDevice) =>
    quiet(() => {
      window.sets.push(on.createQuerySet({ type: 'timestamp', count: SET_SLOTS }))
      const slots = window.sets.length * SET_SLOTS
      window.memory.ensure(slots)
      window.resolved.destroy()
      window.resolved = resolveBuffer(on, slots)
    })
  /** Takes the window's next two slots for a pass begun with `descriptor`, one more query set where
   *  its sets are full (`grow`): its record pushed. */
  const take = (
    window: Window,
    kind: TimedPass['kind'],
    descriptor: GPURenderPassDescriptor | GPUComputePassDescriptor | undefined,
    encoderLabel: string,
  ) => {
    const at = window.slot
    if (at === window.sets.length * SET_SLOTS) grow(window, device!)
    window.slot += 2
    window.passes.push({
      label: descriptor?.label || encoderLabel || `(${kind} pass)`,
      kind,
      at,
      ...emptyWork(),
      batches: 1,
      ...attachments(kind, descriptor),
    })
    return at
  }
  return {
    /** The descriptor a pass begins with: the engine's own, with the bench's timestamps added
     *  when it carries none — a copy, so a descriptor the engine keeps is never changed. One that
     *  carries the engine's own pair is left as it is, the pass timed by that pair (`Borrowed`). */
    wrap<D extends GPURenderPassDescriptor | GPUComputePassDescriptor | undefined>(
      kind: TimedPass['kind'],
      descriptor: D,
      encoderLabel: string,
    ): D {
      const own = descriptor?.timestampWrites
      // The engine writes these slots itself now: no split pass lends them any more (`lend`).
      if (own) lending.release(own)
      if (!current) return descriptor
      if (own) {
        const { querySet, beginningOfPassWriteIndex: begin, endOfPassWriteIndex: end } = own
        if (begin === undefined || end === undefined) current.engineTimed = true
        else
          current.borrowed.push({
            set: querySet,
            begin,
            end,
            at: take(current, kind, descriptor, encoderLabel),
          })
        return descriptor
      }
      const { set, slot } = stampOf(current, take(current, kind, descriptor, encoderLabel))
      const timestampWrites = {
        querySet: set,
        beginningOfPassWriteIndex: slot,
        endOfPassWriteIndex: slot + 1,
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
      windows.set(pass, current)
    },
    /** Whether a frame's window is open. */
    isOpen: () => current !== null,
    lend: lending.lend,
    heardResolve: lending.heardResolve,
    heardCopy: lending.heardCopy,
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
          scratch = null
          lending.reset()
          ring = Array.from({ length: RING }, () => ({
            sets: [on.createQuerySet({ type: 'timestamp', count: SET_SLOTS })],
            resolved: resolveBuffer(on, SET_SLOTS),
            slot: 0,
            engineTimed: false,
            borrowed: [],
            floor: 0n,
            passes: [],
            memory: createSlotMemory(SET_SLOTS),
            frame: 0,
          }))
        })
      current = ring[next++ % RING]
      current.slot = 0
      current.engineTimed = false
      current.borrowed.length = 0
      current.passes.length = 0
      current.frame = ++opened
      return current
    },
    /** Closes a window (the one open when none is named) once everything it encoded was submitted: reads its timestamps back. */
    async close(handle: Window | null = current): Promise<FrameGpu | null> {
      if (handle === current) current = null
      if (!device || !handle) return null
      const { sets, resolved: from, slot: count, passes, memory, frame, borrowed } = handle
      if (!count) return readPasses([], [], handle.engineTimed ? ENGINE : null)
      const on = device
      const [words, refused] = await quiet(() => {
        const encoder = on.createCommandEncoder({ label: 'bench timestamps' })
        // Each set the frame took, its slots taken, at its place in the window's slots.
        for (let first = 0; first < count; first += SET_SLOTS)
          encoder.resolveQuerySet(
            sets[first / SET_SLOTS]!,
            0,
            Math.min(SET_SLOTS, count - first),
            from,
            first * 8,
          )
        on.queue.submit([encoder.finish()])
        const refusal = borrowed.length
          ? copyBorrowed(on, borrowed, from, (bytes) => scratchOf(on, bytes))
          : null
        return Promise.all([read(on, from, count * 8), refusal])
      })
      const stamps = new BigInt64Array(words!.buffer)
      const engineTimed = handle.engineTimed || refused !== null
      const floor = handle.floor
      for (const stamp of stamps) if (stamp > handle.floor) handle.floor = stamp
      const stale = refused ? [] : borrowedStale(stamps, borrowed, frame, memoryOf)
      const written = unwrittenAsZero(stamps, memory.read(frame), floor)
      for (const slot of stale) written[slot] = 0n
      return readPasses(written, passes, notWholeOf(engineTimed, written, passes), floor)
    },
  }
}
