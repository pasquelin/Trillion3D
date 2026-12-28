// Roots appended into a camera cut's room (`runtime.ts`): packed behind the others, their words
// sent, their stretch the root boxes pass's (`../../../placement/roots/rootWorlds.ts`).
import { writePrimitiveWords } from '../worlds/worlds.ts'
import type { DagResources } from '../resources.ts'
import { appendDagRoots, type DagAppended } from '../pack/packAppend.ts'
import type { RangeTarget } from '../runWrites.ts'
import { COLD_WORDS, CLUSTER_WORDS, coldBase } from '../layout.ts'
import { DAG_NODE_FLOATS, type DagRoot } from '../types.ts'
import { voidCuts, type DagRun } from './runtimeOps.ts'
import { createTreeFollower } from '../tree/treeFollow.ts'

/** `GpuSelection.appendRoots`: roots packed behind the others, their words sent. */
export function appendRoots(run: DagRun, roots: readonly DagRoot[]) {
  const { resources, state, uploadResidency } = run
  if (state.disposed || state.dead || state.growing) return false
  const added = appendDagRoots(resources.packed, roots)
  if (!added) return false
  // Their shares' residency first, read with nothing resident: their bits go up with them.
  uploadResidency.append()
  writeAppended(resources, added)
  // The tree the room woke is followed from now on: its first cut fits every group, as a cut made
  // with it does (`createTreeFollower`). A tree followed fits the groups the roots joined, over the
  // leaves of the placements they hold, at the next cut.
  if (added.woke) run.tree = createTreeFollower(resources, run.leaves)
  const [first, end] = added.worlds
  for (let w = first; w < end; w++) run.tree?.touch(w)
  run.boxes.markRange(first, end)
  voidCuts(state, true)
  return true
}

/** The nodes and the records, hot and cold, of `nodes` and `records` sent: the primitives a growth
 *  appended, or the actor that took a slot (`runtimeSeats.ts`). */
export function sendPrimitives(
  { packed, cutTables, cold }: DagResources,
  { nodes: [n0, n1], records: [r0, r1] }: Pick<DagAppended, 'nodes' | 'records'>,
) {
  const send = (target: RangeTarget, source: Float32Array, from: number, bytes: number) =>
    bytes > 0 && target(from, source.buffer as ArrayBuffer, source.byteOffset + from, bytes)
  const nodeBytes = DAG_NODE_FLOATS * 4
  send(cutTables.nodes.target('Node'), packed.nodes, n0 * nodeBytes, (n1 - n0) * nodeBytes)
  const clusters = cutTables.clusters.target('Cluster')
  send(clusters, packed.clusters, r0 * CLUSTER_WORDS * 4, (r1 - r0) * CLUSTER_WORDS * 4)
  const coldAt = coldBase(packed.pageCount)
  send(cold, packed.coldWords, (coldAt + r0 * COLD_WORDS) * 4, (r1 - r0) * COLD_WORDS * 4)
}

/** What `appendDagRoots` wrote, sent: the appended placements' primitive words, frame rows, worlds
 *  and origins, and the placement tree's nodes and member words they joined. Nothing else of the
 *  tables moved: their nodes and records are their primitives', already there. */
function writeAppended(resources: DagResources, added: DagAppended) {
  const { packed, frames, frameData, treeTable } = resources
  const [w0, w1] = added.worlds
  // The primitives it brought, written once, as a packing of every root wrote them.
  sendPrimitives(resources, added)
  // The tree nodes joined, in the run writer's ranges, and the member slots they took; or the whole
  // tree the room woke.
  if (added.woke) treeTable.writeWhole()
  treeTable.writeNodes(added.tree.nodes)
  treeTable.writeMembers(...added.tree.members)
  for (let w = w0; w < w1; w++) writePrimitiveWords(frameData, packed, w)
  frames.writeRows(w0, w1)
  // The appended placements' worlds, one range, and their exact translations, they alone; then the
  // poses the previous image drew them at, the same: they were drawn at none before — each takes
  // its own again as the first frame that draws it posed it, where a parent composes it since.
  frames.writeWorlds(packed.worlds, w0, w1)
  const appended = new Int32Array(w1 - w0)
  for (let k = 0; k < appended.length; k++) appended[k] = w0 + k
  frames.writeWorldOrigins(appended)
  frames.previous.born(w0, w1 - w0)
  frames.previous.arrive(w0, w1)
}
