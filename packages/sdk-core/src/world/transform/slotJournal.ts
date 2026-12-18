/**
 * A JOURNAL OF NODE SLOTS: the slot of each node a kind of write was noted on, in order, in a ring
 * of a power of two slots, no reference to a node held. A reader keeps the count it read up to
 * (`count`) and visits the slots noted since (`slotsNotedSince`), never the nodes it watches; one
 * left more than the ring behind reads every node it watches once. What the page's tree's writes
 * no pose hook hears (`scene/core/nodeEdits.ts`), its world matrices recalculated (`update.ts`,
 * `worldMoves`) and the contents of its nodes written (`nodeEdits.ts`, `contentWrites`) are
 * noted in.
 */
export interface SlotJournal {
  readonly slots: Int32Array
  /** How many slots were noted since the journal was made. */
  count: number
}

/** An empty journal of `capacity` slots, a power of two. */
export const createSlotJournal = (capacity: number): SlotJournal => ({
  slots: new Int32Array(capacity),
  count: 0,
})

/** `slot` noted in `journal`. */
export function noteSlot(journal: SlotJournal, slot: number) {
  journal.slots[journal.count++ & (journal.slots.length - 1)] = slot
}

/** Each slot noted in `journal` from count `from` up to `to` (its count as the visit starts by
 *  default), in order, a slot noted twice twice: one noted by the visit itself is read from `to`
 *  on, the next time; false — the reader reads every node it watches — once the ring no longer
 *  holds an entry not yet read, the visit's own notes overwriting it included. */
export function slotsNotedSince(
  journal: SlotJournal,
  from: number,
  visit: (slot: number) => void,
  to = journal.count,
) {
  const { slots } = journal,
    mask = slots.length - 1
  for (let i = from; i < to; i++) {
    if (journal.count - i > slots.length) return false
    visit(slots[i & mask])
  }
  return true
}
