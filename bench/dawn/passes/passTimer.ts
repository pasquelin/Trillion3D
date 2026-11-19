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
import { alignUp } from '../../../packages/math/src/scalar/integers.ts'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import {
  createSlotMemory,
  type Stale,
} from '../../../packages/sdk-browser/src/diagnostic/time/gpu/slotMemory.ts'
import type { FrameGpu, NotWhole, PassWork, TimedPass } from '../capture/frameGpu.ts'
import { readPasses } from './passSpans.ts'
import { attachmentBytes } from './passSizes.ts'
import { emptyWork } from './passWorkHooks.ts'

/** Timestamps of one query set, two per pass: the most WebGPU lets a set hold. */
const SET_SLOTS = 4096

/** What a render pass stores in its attachments, and how many it cannot size (`attachmentBytes`). */
function attachments(kind: TimedPass['kind'], descriptor: unknown) {
  if (kind !== 'render') return { attachBytes: 0, unsized: 0 }
  const [attachBytes, unsized] = attachmentBytes(descriptor as GPURenderPassDescriptor)
  return { attachBytes, unsized }
}

/** The windows a timer keeps in turn: one, or two when frames are in flight together (`BENCH_FED`). */
const RING = 2

/** Bytes a resolve's destination offset is a multiple of. */
const RESOLVE_ALIGN = 256

/** A pass the engine timed itself: its two timestamps in the engine's query set `set`, at `begin`
 *  and `end`, copied at the close into the window's slots `at` and `at + 1`. */
type Borrowed = { set: GPUQuerySet; begin: number; end: number; at: number }

/** A timestamp of the bench's: its window's query set and slot. */
type Stamp = { set: GPUQuerySet; slot: number }

/** What the engine's read of a slot a split pass lent is given (`lend`): one of the bench's
 *  timestamps; `unwritten`, zero, which it reads as no timestamp of this image; `written`, a value
 *  new to the slot and no time (`heardCopy`), which beside an unwritten other half makes the pair
 *  one it reads invalid (`sample.ts`): its total and its span then none, never a skipped pass's. */
type Lent = Stamp | 'unwritten' | 'written'

/** Where a window's slot `at` lies: its query set and its slot in it. */
const stampOf = (window: Window, at: number): Stamp => ({
  set: window.sets[Math.floor(at / SET_SLOTS)]!,
  slot: at % SET_SLOTS,
})

/** A buffer on `on` that `slots` timestamps are resolved into, copied into and read back from. */
const resolveBuffer = (on: GPUDevice, slots: number) =>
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
type Window = {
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

/** A frame that holds a pass the engine timed whose timestamps the bench could not read: one it
 *  gave fewer than two, or a copy the device refused — a query set the engine let go before the
 *  close (`FrameGpu.notWhole`). */
const ENGINE: NotWhole = { cause: 'engine' }

/** One timestamp to copy: slot `slot` of `set`, to byte `byte` of the destination. */
type SlotCopy = { set: GPUQuerySet; slot: number; byte: number }

/** Encodes on `encoder` the copy of each of `copies` into `into`: each set's range of slots
 *  resolved once into a scratch buffer (`scratchOf`, at the bytes they take, each range at an
 *  offset a resolve takes), then each timestamp copied to its byte. */
function copySlots(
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

/**
 * Submits on `device` the copy of each pass's timestamps the engine wrote in its own query sets
 * into `into`, the window's resolved buffer, at the pass's slots, after the window's own resolve
 * that wrote them first (`copySlots`). A submission of its own, under an error scope: a set the
 * engine let go meanwhile refuses it alone, the bench's own stamps read still. Resolves to the
 * error it met, `null` with none.
 */
function copyBorrowed(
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
function borrowedStale(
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
    current: Window | null = null,
    /** Where the engine's timestamps are resolved before their copy (`copyBorrowed`), grown as
     *  they need. */
    scratch: GPUBuffer | null = null
  /** The pass encoders being tallied, by the record of the pass they run, and the query set its
   *  slots are in. */
  const records = new WeakMap<object, Window['passes'][number]>()
  const labels = new WeakMap<object, string>()
  const windows = new WeakMap<object, Window>()
  /** Split passes the engine timed (`lend`): by the engine's query set and slot, what its read is
   *  given (`Lent`); then, once the engine resolved it, by the buffer it resolved into and the byte
   *  it landed at (`heardResolve`), till the engine copies it out (`heardCopy`). */
  const lent = new WeakMap<GPUQuerySet, Map<number, Lent>>()
  const resolved = new WeakMap<GPUBuffer, Map<number, Lent>>()
  /** The value the last `written` slot was given, and the buffer it is copied from: one more each
   *  time, so the engine's memory of a slot (`slotMemory.ts`) never holds it already. */
  let mark = 0n,
    marks: GPUBuffer | null = null
  /** Where the bench's timestamps a split pass lends are resolved before their copy: the ring's
   *  worth, grown as they need, never destroyed while its device lives — an engine's encoder may
   *  hold it unsubmitted. */
  let lending: GPUBuffer | null = null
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
  /** `lending` grown to `bytes`, the ring's worth at least; the one it replaces is never destroyed. */
  const lendingOf = (on: GPUDevice, bytes: number) =>
    lending && lending.size >= bytes
      ? lending
      : (lending = on.createBuffer({
          label: 'bench timestamps lent to the engine',
          size: Math.max(bytes, RING * SET_SLOTS * 8),
          usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
        }))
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
      if (own) {
        const slots = lent.get(own.querySet)
        slots?.delete(own.beginningOfPassWriteIndex!)
        slots?.delete(own.endOfPassWriteIndex!)
      }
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
    /**
     * The engine's pair `writes` given to a pass the bench split (`splitComputePass`), each piece
     * timed by the bench, `first` and `last` its first piece and its last: the engine reads back the
     * first's beginning and the last's end as its pass's, so its own time of the pass — what its
     * render scale is steered by — is the pieces' together. Its query set's slots stay unwritten;
     * its read of them is given the bench's (`heardResolve`, `heardCopy`), never what its slots held
     * from an earlier image, which its memory of them may not hold and would take for this image's.
     * A pass that dispatched nothing, no piece at all, has its read given zero: unwritten, a pass
     * the driver skipped. One whose pieces ran and the bench timed no span of — begun with no
     * window open — has it given an invalid pair (`Lent`): it ran, its time unknown, and the engine
     * holds no frame span that would end before its work.
     */
    lend(writes: GPUComputePassTimestampWrites, first?: object, last?: object) {
      const { querySet, beginningOfPassWriteIndex: begin, endOfPassWriteIndex: end } = writes
      const from = first && records.get(first),
        to = last && records.get(last),
        opening = first && windows.get(first),
        closing = last && windows.get(last)
      const [opened, closed]: [Lent, Lent] =
        from && to && opening && closing
          ? [stampOf(opening, from.at), stampOf(closing, to.at + 1)]
          : first
            ? ['written', 'unwritten']
            : ['unwritten', 'unwritten']
      let slots = lent.get(querySet)
      if (!slots) lent.set(querySet, (slots = new Map()))
      if (begin !== undefined) slots.set(begin, opened)
      if (end !== undefined) slots.set(end, closed)
    },
    /** The engine resolved `count` slots of `querySet` from `first` into `destination` at byte
     *  `offset`: the slots lent among them (`lend`) are now at their bytes there, and what was
     *  noted at the bytes it overwrote is gone. */
    heardResolve(
      querySet: GPUQuerySet,
      first: number,
      count: number,
      destination: GPUBuffer,
      offset: number,
    ) {
      let at = resolved.get(destination)
      for (const byte of at?.keys() ?? [])
        if (byte >= offset && byte < offset + count * 8) at!.delete(byte)
      const slots = lent.get(querySet)
      if (!slots) return
      for (const [slot, stamp] of slots) {
        if (slot < first || slot >= first + count) continue
        slots.delete(slot)
        if (!at) resolved.set(destination, (at = new Map()))
        at.set(offset + (slot - first) * 8, stamp)
      }
    },
    /** The engine copied `size` bytes of `source` from `sourceOffset` into `destination` at
     *  `destinationOffset` on `encoder`: what was lent among them (`Lent`) is laid there after it,
     *  over the slots the engine left unwritten — the bench's timestamps, zero, or the next `mark`. */
    heardCopy(
      encoder: GPUCommandEncoder,
      source: GPUBuffer,
      sourceOffset: number,
      destination: GPUBuffer,
      destinationOffset: number,
      size: number,
    ) {
      const at = resolved.get(source)
      if (!at?.size || !device) return
      const taken: SlotCopy[] = [],
        zeros: number[] = [],
        written: number[] = []
      for (const [byte, stamp] of at) {
        if (byte < sourceOffset || byte >= sourceOffset + size) continue
        at.delete(byte)
        const into = destinationOffset + byte - sourceOffset
        if (stamp === 'unwritten') zeros.push(into)
        else if (stamp === 'written') written.push(into)
        else taken.push({ ...stamp, byte: into })
      }
      if (!taken.length && !zeros.length && !written.length) return
      const on = device
      quiet(() => {
        for (const byte of zeros) encoder.clearBuffer(destination, byte, 8)
        if (taken.length) copySlots(encoder, taken, destination, (bytes) => lendingOf(on, bytes))
        if (!written.length) return
        // Laid on the queue before the encoder is submitted, after every submission before it.
        marks ??= on.createBuffer({
          label: 'bench mark lent to the engine',
          size: 8,
          usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        })
        on.queue.writeBuffer(marks, 0, BigUint64Array.of(++mark))
        for (const byte of written) encoder.copyBufferToBuffer(marks, 0, destination, byte, 8)
      })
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
          scratch = null
          lending = null
          marks = null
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
