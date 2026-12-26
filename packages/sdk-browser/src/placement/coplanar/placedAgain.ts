/**
 * THE NODES PLACED AGAIN: a mesh drawn already that left the scene and came back takes a new number
 * (`notePlaced`, `../../session/world/members.ts`), though no row of it may be written. Its slot is
 * noted here as it comes back, and each session looks at its layers again at its next image
 * (`sessionCoplanar.ts`, `followPlaced`).
 */
import {
  createSlotJournal,
  noteSlot,
  slotsNotedSince,
} from '../../../../sdk-core/src/world/transform/slotJournal.ts'

const again = createSlotJournal(4096)

/** `node`, drawn already, came back to the scene. */
export const notePlacedAgain = (node: { readonly index: number }) => noteSlot(again, node.index)

/** How many nodes were placed again since the page loaded. */
export const placedAgain = () => again.count

/** The slot of each node placed again from count `from` on; false once they are no longer all held. */
export const placedAgainSince = (from: number, visit: (slot: number) => void) =>
  slotsNotedSince(again, from, visit)
