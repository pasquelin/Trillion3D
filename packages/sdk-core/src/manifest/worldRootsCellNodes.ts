/**
 * The world's culling hierarchy cut into one hierarchy an HLOD cell (`worldRootsCell.ts`).
 *
 * The world's tree holds each actor's own subtree under nodes over several cells
 * (`chain/merge.rs`, `actor_subtrees`). A cell keeps the nodes whose clusters are all its own, their
 * boxes, balls and errors unchanged. The nodes over several cells go. A cell left with several
 * subtrees — an actor a material section, or an actor of several runs — takes a tree over their
 * roots, `FANOUT` children a node as the compiler's, in the order the world has them. Its first node
 * is its root, and every node's children lie after it, side by side.
 */
import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import { sphereUnion } from '../../../math/src/geometry/sphere.ts'
import { CULLING_STRIDE } from '../contracts/writtenFormats.ts'
import {
  CULL_CEIL,
  CULL_CHILD_COUNT,
  CULL_FIRST_CHILD,
  CULL_FIRST_PAGE,
  CULL_FLOOR,
  CULL_MAX,
  CULL_MIN,
  CULL_PAGE_COUNT,
  CULL_SPHERE,
} from './cullingFields.ts'
import type { FiledByCell } from './filedByCell.ts'
import type { WorldRootsDag } from './worldRootsTable.ts'
import { refuseWorldRoots } from './worldRoots.ts'

/** Children of a node, the compiler's (`culling.rs`, `CULLING_FANOUT`). */
const FANOUT = 4
/** A node's cell when its clusters lie in several, and when nothing has named it yet. */
const [SEVERAL, UNSEEN] = [-1, -2]

/** The nodes of a tree over `roots` roots, its root to its last level above them. */
function nodesOver(roots: number) {
  let nodes = 0
  for (let below = roots; below > 1; nodes += below) below = ceilDiv(below, FANOUT)
  return nodes
}

/** What the checks of a hierarchy read of its records: a world DAG's or one cell's. */
type NodeRecords = Pick<WorldRootsDag, 'view' | 'nodes' | 'clusters' | 'nodeAt'>

/** The number `k` of the records' node `node`. */
const field = (dag: NodeRecords, node: number, k: number) =>
  dag.view.getFloat64(dag.nodeAt(node) + 8 * k, true)

/** The range node `node` names, its first and its end: `first` and `count` its two fields. */
function rangeOf(dag: NodeRecords, node: number, [first, count]: [number, number], end: number) {
  const from = field(dag, node, first),
    to = from + field(dag, node, count)
  if (!(Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to > from && to <= end))
    refuseWorldRoots(`culling node ${node} range`)
  return [from, to]
}

/** Each node's cell, `SEVERAL` for one over several, read children first. Refused: a node its
 *  parent does not precede, one two nodes name or none does, a leaf of two cells, and a cluster in
 *  two leaves or none. */
export function nodeCells(dag: NodeRecords, cellOf: Int32Array) {
  const cells = new Int32Array(dag.nodes).fill(UNSEEN),
    named = new Uint8Array(dag.nodes),
    covered = new Uint8Array(dag.clusters)
  /** `node`'s cell once it holds a cluster or a child of cell `cell`. */
  const joined = (node: number, cell: number) =>
    cells[node] === UNSEEN || cells[node] === cell ? cell : SEVERAL
  const claim = (marks: Uint8Array, at: number, what: string) => {
    if (marks[at]) refuseWorldRoots(`${what} ${at} under two culling nodes`)
    marks[at] = 1
  }
  for (let node = dag.nodes - 1; node >= 0; node--) {
    if (field(dag, node, CULL_CHILD_COUNT) > 0) {
      const [from, to] = rangeOf(dag, node, [CULL_FIRST_CHILD, CULL_CHILD_COUNT], dag.nodes)
      if (from <= node) refuseWorldRoots(`culling node ${node} before its parent`)
      for (let child = from; child < to; child++) {
        claim(named, child, 'culling node')
        cells[node] = joined(node, cells[child])
      }
      continue
    }
    const [from, to] = rangeOf(dag, node, [CULL_FIRST_PAGE, CULL_PAGE_COUNT], dag.clusters)
    for (let cluster = from; cluster < to; cluster++) {
      claim(covered, cluster, 'cluster')
      cells[node] = joined(node, cellOf[cluster])
    }
    if (cells[node] === SEVERAL) refuseWorldRoots(`culling leaf ${node} spans HLOD cells`)
  }
  if (named.indexOf(0, 1) >= 0)
    refuseWorldRoots(`culling node ${named.indexOf(0, 1)} has no parent`)
  if (covered.includes(0)) refuseWorldRoots(`cluster ${covered.indexOf(0)} in no culling leaf`)
  return cells
}

/** The nodes that head a cell's subtree: of one cell, under no node of one cell. */
function subtreeRoots(dag: WorldRootsDag, cells: Int32Array) {
  const roots = new Uint8Array(dag.nodes)
  if (cells[0] !== SEVERAL) roots[0] = 1
  for (let node = 0; node < dag.nodes; node++) {
    if (cells[node] !== SEVERAL) continue
    const [from, to] = rangeOf(dag, node, [CULL_FIRST_CHILD, CULL_CHILD_COUNT], dag.nodes)
    for (let child = from; child < to; child++) roots[child] = cells[child] === SEVERAL ? 0 : 1
  }
  return roots
}

/** Writes at `node` the node over the `count` nodes from `first`: the box of their boxes, the ball
 *  of their balls, the least of their own errors, the largest of their replacements' (-1 as soon as
 *  one holds a root). `base` is the cell's first node. */
function writeOver(
  nodes: Float64Array,
  node: number,
  [first, count]: [number, number],
  base: number,
) {
  const at = node * CULLING_STRIDE,
    from = first * CULLING_STRIDE
  nodes.copyWithin(at, from, from + CULL_FIRST_CHILD)
  for (let child = from + CULLING_STRIDE; child < from + count * CULLING_STRIDE;) {
    for (let axis = 0; axis < 3; axis++) {
      nodes[at + CULL_MIN + axis] = Math.min(nodes[at + CULL_MIN + axis], nodes[child + axis])
      nodes[at + CULL_MAX + axis] = Math.max(
        nodes[at + CULL_MAX + axis],
        nodes[child + CULL_MAX + axis],
      )
    }
    sphereUnion(nodes, at + CULL_SPHERE, nodes, child + CULL_SPHERE)
    const [ceil, other] = [nodes[at + CULL_CEIL], nodes[child + CULL_CEIL]]
    nodes[at + CULL_CEIL] = Math.min(ceil, other) < 0 ? -1 : Math.max(ceil, other)
    nodes[at + CULL_FLOOR] = Math.min(nodes[at + CULL_FLOOR], nodes[child + CULL_FLOOR])
    child += CULLING_STRIDE
  }
  nodes[at + CULL_FIRST_CHILD] = first - base
  nodes[at + CULL_CHILD_COUNT] = count
}

/** Where each node goes: each cell's tree over its subtrees' roots, those roots, then its other
 *  nodes, each in the world's order. */
function layNodes(cells: Int32Array, roots: Uint8Array, cellCount: number) {
  const start = new Uint32Array(cellCount + 1),
    rootCount = new Uint32Array(cellCount)
  cells.forEach((cell, node) => {
    if (cell === SEVERAL) return
    start[cell + 1]++
    rootCount[cell] += roots[node]
  })
  const nextRoot = new Uint32Array(cellCount),
    nextOther = new Uint32Array(cellCount)
  for (let cell = 0; cell < cellCount; cell++) {
    nextRoot[cell] = start[cell] + nodesOver(rootCount[cell])
    nextOther[cell] = nextRoot[cell] + rootCount[cell]
    start[cell + 1] += nextRoot[cell]
  }
  const place = new Uint32Array(cells.length)
  cells.forEach((cell, node) => {
    if (cell !== SEVERAL) place[node] = roots[node] ? nextRoot[cell]++ : nextOther[cell]++
  })
  return { start, rootCount, place }
}

/** The DAG's culling nodes filed by cell: cell `c`'s from `start[c]` to `start[c + 1]`, naming its
 *  own nodes and its own clusters, `clusters` saying where each lies. */
export function cutCullingNodes(dag: WorldRootsDag, clusters: FiledByCell, cellCount: number) {
  // A world of rows alone has one empty node, no cell's.
  if (dag.clusters === 0)
    return { start: new Uint32Array(cellCount + 1), nodes: new Float64Array() }
  const cells = nodeCells(dag, clusters.cellOf)
  const { start, rootCount, place } = layNodes(cells, subtreeRoots(dag, cells), cellCount)
  const nodes = new Float64Array(CULLING_STRIDE * start[cellCount])
  cells.forEach((cell, node) => {
    if (cell === SEVERAL) return
    const at = CULLING_STRIDE * place[node]
    for (let k = 0; k < CULLING_STRIDE; k++) nodes[at + k] = field(dag, node, k)
    if (nodes[at + CULL_CHILD_COUNT] > 0)
      nodes[at + CULL_FIRST_CHILD] = place[nodes[at + CULL_FIRST_CHILD]] - start[cell]
    else
      nodes[at + CULL_FIRST_PAGE] =
        clusters.place[nodes[at + CULL_FIRST_PAGE]] - clusters.start[cell]
  })
  for (let cell = 0; cell < cellCount; cell++) {
    let count = rootCount[cell],
      first = start[cell] + nodesOver(count)
    while (count > 1) {
      const above = ceilDiv(count, FANOUT)
      for (let k = 0; k < above; k++)
        writeOver(
          nodes,
          first - above + k,
          [first + FANOUT * k, Math.min(FANOUT, count - FANOUT * k)],
          start[cell],
        )
      ;[first, count] = [first - above, above]
    }
  }
  return { start, nodes }
}
