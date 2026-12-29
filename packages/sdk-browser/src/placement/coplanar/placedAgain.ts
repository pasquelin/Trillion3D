/**
 * THE NODES PLACED AGAIN: a mesh drawn already that left the scene and came back takes a new number
 * (`enteredWorld`, `../../session/world/members.ts`), though no row of it may be written. Its slot is
 * noted here as it comes back, and each session looks at its layers again at its next image
 * (`sessionCoplanar.ts`, `followPlaced`).
 */
import {
  createSlotJournal,
  noteSlot,
} from '../../../../sdk-core/src/world/transform/slotJournal.ts'

/** The slots of the nodes placed again since the page loaded: the sessions read it from the count each last read. */
export const placedAgain = createSlotJournal(4096)

/** `node`, drawn already, came back to the scene. */
export const notePlacedAgain = (node: { readonly index: number }) =>
  noteSlot(placedAgain, node.index)
