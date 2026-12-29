import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { rootSource } from '../../placement/hidden.ts'

import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { NODE_ALIVE } from '../../../../sdk-core/src/world/transform/nodeFlags.ts'
import type { TransformTree } from '../../../../sdk-core/src/world/transform/transformTree.ts'
import { nextInSubtree } from '../../../../sdk-core/src/world/transform/links.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'

type Roots = readonly ClusterRoot<PageRec>[]

/** No slot, no rank: what a table starts from, grown before it is written. */
const NOTHING = new Int32Array(0)

/** The entries of one list by their source node's slot in `tree`, taken at the list's length and at
 *  its sources' revision: three flat arrays, read by index, with nothing for a collection to walk. */
type BySlot = {
  tree: TransformTree
  length: number
  revision: number
  /** Per slot, one past the rank of the first entry of the node it holds, 0 for none; grown to the
   *  largest held, doubled as it grows, a slot past its end holding none. */
  first: Int32Array
  /** Per rank, one past the rank of its node's next entry, 0 for its last. */
  next: Int32Array
  /** Per rank, its source node, when it has one in `tree`. */
  nodes: (Object3D | undefined)[]
}

/** A list's index by node, held by the list's owner (the layout's roots, the blend state's draws):
 *  built at its first read, the entries a list gained in place read behind the others', again when its sources moved — `revision`,
 *  raised when a row is re-seated on another mesh (`../../placement/update.ts`). */
export type NodeIndex = { revision: number; held?: BySlot }

/** What a rebuild reads the sources into, and where each node's last entry stands while it links:
 *  kept, so a rebuild allocates nothing for a list no longer than one before it. */
let reading: BySlot['nodes'] = [],
  lastOf = new Int32Array(0)

/** `held` lets go of its nodes and slots, each it wrote cleared: a rebuild costs its entries, never
 *  the tree. Its `nodes`, emptied, are returned to read into. */
function emptied({ first, nodes, length }: BySlot) {
  for (let i = 0; i < length; i++) {
    const node = nodes[i]
    if (!node) continue
    first[node.index] = 0
    nodes[i] = undefined
  }
  return nodes
}

/** The entries of `held.nodes` from `from` on, behind those linked, linked as a rebuild would (`link`), in tables that reach
 *  `slots`: each node's list is walked to its end once. */
function linkBehind(held: BySlot, from: number, slots: number) {
  const { nodes, length } = held,
    first = (held.first = resized(held.first, slots)),
    next = (held.next = resized(held.next, length)),
    ends = new Map<Object3D, number>()
  for (let i = from; i < length; i++) {
    next[i] = 0
    const node = nodes[i]
    if (!node) continue
    const head = first[node.index] - 1
    if (head >= 0 && nodes[head] === node) {
      let end = ends.get(node) ?? head
      while (next[end]) end = next[end] - 1
      next[end] = i + 1
    } else first[node.index] = i + 1
    ends.set(node, i)
  }
}

/** Entry `i` of the list `index` was built of draws nothing any more: out of its node's list, its source let go. */
export function forgetEntry({ held }: NodeIndex, i: number) {
  const node = held?.nodes[i]
  if (!held || !node) return
  const { first, next, nodes } = held
  nodes[i] = undefined
  let at = first[node.index] - 1
  if (at === i) first[node.index] = next[i]
  else {
    while (at >= 0 && next[at] !== i + 1) at = next[at] - 1
    if (at >= 0) next[at] = next[i]
  }
  next[i] = 0
}

/** The entries read into `held.nodes` linked, each into its node's list, in rank order. A slot held
 *  by another node is given to this one: a node destroyed, its slot taken. */
function link(held: BySlot, slots: number) {
  const { nodes, length } = held,
    first = (held.first = resized(held.first, slots)),
    next = (held.next = resized(held.next, length))
  lastOf = resized(lastOf, length)
  for (let i = 0; i < length; i++) {
    next[i] = 0
    const node = nodes[i]
    if (!node) continue
    const head = first[node.index] - 1
    if (head >= 0 && nodes[head] === node) {
      next[lastOf[head]] = i + 1
      lastOf[head] = i
    } else {
      first[node.index] = i + 1
      lastOf[i] = i
    }
  }
}

/** The source in `tree` of each entry from `from` on read into `reading`, from its start; how many slots they reach. One that
 *  throws leaves `reading` holding no node. */
function readSources<E>(
  entries: readonly E[],
  sourceOf: (entry: E) => Object3D | undefined,
  tree: TransformTree,
  from: number,
) {
  let slots = 0,
    i = 0
  try {
    for (; i < entries.length - from; i++) {
      const source = sourceOf(entries[from + i]),
        node = source && Object3D._treeOf(source) === tree ? source : undefined
      reading[i] = node
      if (node && node.index >= slots) slots = node.index + 1
    }
  } catch (thrown) {
    reading.fill(undefined, 0, i)
    throw thrown
  }
  return slots
}

function bySlot<E>(
  entries: readonly E[],
  sourceOf: (entry: E) => Object3D | undefined,
  tree: TransformTree,
  index: NodeIndex,
) {
  const { held, revision } = index,
    { length } = entries
  if (held?.tree === tree && held.length === length && held.revision === revision) return held
  const from =
    held?.tree === tree && held.revision === revision && held.length < length ? held.length : 0
  // Every source read before anything is written: one that throws leaves the index it found.
  const slots = readSources(entries, sourceOf, tree, from)
  if (held && from) {
    for (let i = from; i < length; i++) held.nodes[i] = reading[i - from]
    reading.fill(undefined, 0, length - from)
    held.length = length
    linkBehind(held, from, slots)
    return held
  }
  const nodes = reading
  reading = held ? emptied(held) : []
  const built = held ?? { tree, length, revision, first: NOTHING, next: NOTHING, nodes }
  built.tree = tree
  built.length = length
  built.revision = revision
  built.nodes = nodes
  link(built, slots)
  return (index.held = built)
}

/**
 * The entries of `entries` whose source node (`sourceOf`) lies in the subtree of `node`, read in
 * its slot of the page's tree — each once, in the walk's order —, written into `out` from
 * `at` on; returns where they end. A slot freed since, or whose node was destroyed and its slot
 * taken by another, holds none of the old node's entries. `out` is never truncated: it keeps its
 * storage and grows only past its length. `index` is the list's index by node, its owner's.
 */
export function appendUnder<E>(
  entries: readonly E[],
  sourceOf: (entry: E) => Object3D | undefined,
  node: Object3D,
  out: number[],
  at: number,
  index: NodeIndex,
) {
  const tree = Object3D._treeOf(node),
    slot = node.index
  if (!(tree.flags[slot] & NODE_ALIVE)) return at
  const { first, next, nodes } = bySlot(entries, sourceOf, tree, index)
  let count = at
  for (let j = slot; j >= 0; j = nextInSubtree(tree, j, slot)) {
    let rank = j < first.length ? first[j] : 0
    if (!rank || !nodes[rank - 1]!._alive) continue
    for (; rank; rank = next[rank - 1]) out[count++] = rank - 1
  }
  return count
}

/** The roots a layout holds, and their index by node, its slots made at its first read. */
export type RootsOwner = { readonly selectionRoots: Roots; rootIndex: NodeIndex }

/** Calls `visit` on the rank of each selection root of `layout` that draws the node at `slot` of
 *  `tree`, read as `appendUnder` reads it, its subtree apart. */
export function eachRootAt(
  { selectionRoots, rootIndex }: RootsOwner,
  tree: TransformTree,
  slot: number,
  visit: (rank: number) => void,
) {
  const { first, next } = bySlot(selectionRoots, rootSource, tree, rootIndex)
  for (let rank = first[slot] ?? 0; rank; rank = next[rank - 1]) visit(rank - 1)
}

/** `appendUnder` over the selection roots of `layout`, by the node each draws (`rootSource`). */
export const appendRootsUnder = (layout: RootsOwner, node: Object3D, out: number[], at: number) =>
  appendUnder(layout.selectionRoots, rootSource, node, out, at, layout.rootIndex)
