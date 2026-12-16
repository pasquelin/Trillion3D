import { removeTreeNode, reparentTreeNode } from '../../world/transform/structure.ts'
import { nextInSubtree } from '../../world/transform/links.ts'
import { createSlotJournal, noteSlot, slotsNotedSince } from '../../world/transform/slotJournal.ts'
import { NODE_AUTO_UPDATE } from '../../world/transform/nodeFlags.ts'
import {
  setTreeNodeAutoUpdate,
  setTreeNodeLocalMatrix,
  type TransformTree,
} from '../../world/transform/transformTree.ts'

/** How many times any scene node was renamed or changed parent since the page loaded: an answer
 *  found by walking names — the engine's name index of a prepared scene — holds while it stands. */
let edits = 0
/**
 * The slots of the nodes a field no pose hook hears was written on through the engine — every scene
 * node a slot of the page's one tree (`world/object/objectSpace.ts`), none held —, in order: a
 * visibility changed, a shadow flag, the `matrix` getter, a local matrix set, its automatic
 * update, a parent, a light's numbers or colours (through their methods), a matrix storage of its
 * own taken. Numbers written straight into an array a caller kept (`matrix.elements`) or into a
 * colour's `r`, `g`, `b` are noted once announced — `matrixWorldNeedsUpdate = true`, a light's
 * `needsUpdate = true` —. A reader keeps the count it read up to (`nodeWrites`) and reads the nodes
 * written since (`nodesWrittenSince`), never the scene: the scene watch reads those alone
 * (`host/scan/watch.ts`). Bounded: a ring of 4096 slots (`SlotJournal`), and a reader left more
 * than that behind reads every node it watches once. A node destroyed notes each node of its
 * subtree: each is gone.
 */
const journal = /* @__PURE__ */ createSlotJournal(4096)

/**
 * The slots of the nodes whose content was written — a mesh's geometry or material replaced or
 * written, as it hears them while in a world, its placements written, shown, hidden or counted
 * anew, a model's dress or its copies' seed —, in order, as the writes above are
 * (`noteContentWrite`): a reader of what a node draws reads those alone (`contentsWrittenSince`,
 * the grass's undersides). Bounded alike: a ring of 4096 slots.
 */
const contents = /* @__PURE__ */ createSlotJournal(4096)

/** How many content writes were noted since the page loaded. */
export const contentWrites = () => contents.count

/** The content of `node` was written: its slot noted, no reference to it held. */
export const noteContentWrite = (node: { readonly index: number }) => noteSlot(contents, node.index)

/** The slot of each node whose content was written from count `from` up to `to`, as
 *  `nodesWrittenSince` reads the writes above. */
export const contentsWrittenSince = (from: number, visit: (slot: number) => void, to?: number) =>
  slotsNotedSince(contents, from, visit, to)

/** The current count: compare it with the one an answer was built under. */
export const objectEdits = () => edits

/** A name or a parent changed. */
export const noteObjectEdit = () => void edits++

/** How many node field writes no pose hook hears were noted since the page loaded. */
export const nodeWrites = () => journal.count

/** A field no pose hook hears was written on `node`: its slot noted, no reference to it held. */
export const noteNodeWrite = (node: { readonly index: number }) => noteSlotWrite(node.index)

/** How many times a node's far-field flag changed since the page loaded (`Object3D.farField`),
 *  apart from the other fields a write notes: what the primed draw's set is read again by. */
let farFields = 0

/** The far-field flags' count: compare it with the one a set was read under. */
export const farFieldEdits = () => farFields

/** A node's far-field flag changed. */
export const noteFarFieldEdit = () => void farFields++

/** Whether a reader is taking in a write it already read (`unnoted`): nothing is noted then. */
let muted = false

/** `noteNodeWrite` of the node at `slot` of the page's tree. */
function noteSlotWrite(slot: number) {
  if (!muted) noteSlot(journal, slot)
}

/** Runs `take`, which takes into the tree a write its caller already read — a matrix the scene
 *  watch compared —, noting nothing: the write is not read a second time. */
export function unnoted(take: () => void) {
  muted = true
  try {
    take()
  } finally {
    muted = false
  }
}

/** The slot of each node written from count `from` up to `to` (`nodeWrites`, the count as the
 *  visit starts by default), in order, a node written twice twice: a write the visit itself makes
 *  is read from `to` on, the next time; false — the reader reads every node it watches — once the
 *  ring no longer holds an entry not yet read, the visit's own writes overwriting it included. */
export const nodesWrittenSince = (from: number, visit: (slot: number) => void, to?: number) =>
  slotsNotedSince(journal, from, visit, to)

/** `reparentTreeNode`, counted: the one way a node changes parent. */
export function reparentTransformNode(tree: TransformTree, node: number, parent: number) {
  reparentTreeNode(tree, node, parent)
  noteObjectEdit()
  noteSlotWrite(node)
}

/** `removeTreeNode`, counted: a freed node leaves its parent, and each node of its subtree — the
 *  leaves its lazy lists hold among them — is noted as it goes, before its slot is freed. */
export function removeTransformNode(tree: TransformTree, node: number) {
  for (let j = node; j >= 0; j = nextInSubtree(tree, j, node)) {
    noteSlotWrite(j)
    for (let leaf = tree.firstLazy[j]; leaf >= 0; leaf = tree.nextSibling[leaf]) noteSlotWrite(leaf)
  }
  removeTreeNode(tree, node)
  noteObjectEdit()
}

/** `setTreeNodeLocalMatrix`, counted: a scene node's matrix set by hand. */
export function setNodeLocalMatrix(tree: TransformTree, node: number, m: ArrayLike<number>) {
  setTreeNodeLocalMatrix(tree, node, m)
  noteSlotWrite(node)
}

/** `setTreeNodeAutoUpdate`, counted when the flag flips: whether a scene node's matrix follows its
 *  pose. */
export function setNodeAutoUpdate(tree: TransformTree, node: number, auto: boolean) {
  const was = (tree.flags[node] & NODE_AUTO_UPDATE) !== 0
  setTreeNodeAutoUpdate(tree, node, auto)
  if (was !== auto) noteSlotWrite(node)
}
