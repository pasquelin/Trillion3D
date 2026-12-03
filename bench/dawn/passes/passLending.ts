// What the engine's read of a slot a split pass lent is given: the bench's timestamps, zero, or a
// value new to the slot, laid where the engine copies its own timestamps out (`splitDispatch.ts`).
import {
  RING,
  SET_SLOTS,
  stampOf,
  copySlots,
  type SlotCopy,
  type Stamp,
  type Window,
} from './passWindow.ts'

/** What the engine's read of a slot a split pass lent is given (`lend`): one of the bench's
 *  timestamps; `unwritten`, zero, which it reads as no timestamp of this image; `written`, a value
 *  new to the slot and no time (`heardCopy`), which beside an unwritten other half makes the pair
 *  one it reads invalid (`sample.ts`): its total and its span then none, never a skipped pass's. */
type Lent = Stamp | 'unwritten' | 'written'

/** The lending of one timer: `deviceOf` its device now, `quiet` runs the bench's own commands
 *  uncounted, `records` and `windows` where the passes it follows are recorded. */
export function createLending(
  quiet: <T>(work: () => T) => T,
  deviceOf: () => GPUDevice | null,
  records: WeakMap<object, Window['passes'][number]>,
  windows: WeakMap<object, Window>,
) {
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
  /** `lending` grown to `bytes`, the ring's worth at least; the one it replaces is never destroyed. */
  const lendingOf = (on: GPUDevice, bytes: number) =>
    lending && lending.size >= bytes
      ? lending
      : (lending = on.createBuffer({
          label: 'bench timestamps lent to the engine',
          size: Math.max(bytes, RING * SET_SLOTS * 8),
          usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
        }))
  return {
    /** A pass the engine begins with its own pair `own`: no split pass lends those slots any more. */
    release(own: GPUComputePassTimestampWrites | GPURenderPassTimestampWrites) {
      const slots = lent.get(own.querySet)
      slots?.delete(own.beginningOfPassWriteIndex!)
      slots?.delete(own.endOfPassWriteIndex!)
    },
    /** A new device: what was made on the old one is let go. */
    reset() {
      lending = null
      marks = null
    },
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
      const device = deviceOf()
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
  }
}
