import { resized } from '../../../../../math/src/sequence/resized.ts'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'

/**
 * A set of scene nodes, as a batch of moved nodes is held: each once, in the order first added, one
 * added during a walk walked too. A node is found by its slot in the page's tree, an integer read
 * with nothing hashed, and emptied the set keeps its storage: a frame that fills it again allocates
 * nothing. The table weighs four bytes per slot up to the largest added, doubled as it grows, so
 * eight at most. `createMarkedList` lists integers: it cannot tell two nodes at one slot apart.
 *
 * A slot holds one node at a time; a node destroyed in the batch gives its slot to a new one, and
 * the second to come is found in `sharing`, as any set would find it.
 */
export class NodeMarks {
  /** The nodes in the order first added, `count` of them; the rest of the array is empty. */
  readonly list: (Object3D | null)[] = []
  count = 0
  /** Per slot, one past the rank of the first node added at it, 0 for none. */
  private at = new Int32Array(0)
  private sharing: Set<Object3D> | null = null

  /** Whether `node` was added since the last `clear`. */
  has(node: Object3D) {
    const { at } = this,
      slot = node.index,
      rank = slot < at.length ? at[slot] : 0
    if (!rank) return false
    return this.list[rank - 1] === node || (this.sharing !== null && this.sharing.has(node))
  }

  /** Adds `node` unless it is held already; true when it was not. */
  add(node: Object3D) {
    const slot = node.index
    if (slot >= this.at.length) this.at = resized(this.at, slot + 1)
    const rank = this.at[slot]
    if (!rank) this.at[slot] = this.count + 1
    else if (this.list[rank - 1] === node) return false
    else if ((this.sharing ??= new Set()).has(node)) return false
    else this.sharing.add(node)
    this.list[this.count++] = node
    return true
  }

  /** Holds nothing: no node is kept alive, a slot it holds being freed when it is collected. */
  clear() {
    const { at, list } = this
    for (let k = 0; k < this.count; k++) {
      at[list[k]!.index] = 0
      list[k] = null
    }
    this.count = 0
    this.sharing?.clear()
  }
}

/** A `NodeMarks` as its readers hold it. */
export type MovedNodes = Pick<NodeMarks, 'list' | 'count' | 'has'>
