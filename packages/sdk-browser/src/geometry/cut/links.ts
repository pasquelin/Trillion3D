import { CULL_CHILD_COUNT, CULL_FIRST_PAGE, CULL_PAGE_COUNT } from '../dag/types.ts'
import type { ClusterStructureIndex } from '../selection/types.ts'

/** The group that produced `page`, when it waits on a finer level of its own: none for a cluster of
 *  the finest level, nor for one of an assembly's group over its instances' roots alone — its finer
 *  level is the instances, which draw themselves (`../dag/shader/rootParentWgsl.ts`). */
export function finerGroup(structure: ClusterStructureIndex, page: number) {
  const g = structure.sources[page]
  return g >= 0 && holdsChildren(structure, g) ? g : -1
}

/** Whether group `g` holds a child of its own: its outputs wait on it (`finerGroup`). */
const holdsChildren = (structure: ClusterStructureIndex, g: number) =>
  structure.childOffsets[g] < structure.childOffsets[g + 1]

/** Per DAG: how many roots each group outputs — outputs nothing replaces —, which stand in together
 *  (`./readiness.ts`). A property of the DAG, derived once and shared by its placements. */
const rootCountsOf = new WeakMap<ClusterStructureIndex, Int32Array>()

export function rootCounts(s: ClusterStructureIndex) {
  let counts = rootCountsOf.get(s)
  if (counts) return counts
  counts = new Int32Array(s.groupCount)
  for (let g = 0; g < s.groupCount; g++)
    for (let i = s.outputOffsets[g]; i < s.outputOffsets[g + 1]; i++)
      if (s.owners[s.outputs[i]] < 0) counts[g]++
  rootCountsOf.set(s, counts)
  return counts
}

/**
 * Upward links of the culling hierarchy: each cluster's leaf node, and the node count. The DAG's
 * shape depends on no world matrix: they are computed once per primitive and shared by all of its
 * instances.
 *
 * They lead a cluster to the leaf that holds it without sweeping the hierarchy: the level its
 * descent must reach once it is resident (`../dag/hierarchy.ts`, `pageDepths`).
 */
export type CullingLinks = { nodeCount: number; leafOfPage: Int32Array }

export function cullingLinks(
  { nodes, stride }: { nodes: Float64Array; stride: number },
  pages: number,
): CullingLinks {
  const nodeCount = (nodes.length / stride) | 0
  const leafOfPage = new Int32Array(pages).fill(-1)
  for (let node = 0; node < nodeCount; node++) {
    const base = node * stride
    if (nodes[base + CULL_CHILD_COUNT] > 0) continue
    const firstPage = nodes[base + CULL_FIRST_PAGE],
      pageCount = nodes[base + CULL_PAGE_COUNT]
    for (let i = 0; i < pageCount; i++) leafOfPage[firstPage + i] = node
  }
  return { nodeCount, leafOfPage }
}

/** Links derived for a hierarchy collected without them, shared by its placements and by every
 *  backend that reads it: made once per DAG. */
const linksOf = new WeakMap<Float64Array, CullingLinks>()

/** The hierarchy's own links, or those derived once for it. */
export function linksFor(
  culling: { nodes: Float64Array; stride: number; links?: CullingLinks },
  pages: number,
) {
  if (culling.links) return culling.links
  let links = linksOf.get(culling.nodes)
  if (!links) linksOf.set(culling.nodes, (links = cullingLinks(culling, pages)))
  return links
}
