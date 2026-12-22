import type { ClusterGroup, ClusterStructure } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { ClusterStructureIndex } from './types.ts'

/** What a group links: the clusters it replaces and those it gives in their stead. */
export type GroupLinks = Pick<ClusterGroup, 'children' | 'outputs'>

/** Group `g`'s links read into `t`, each page named once. */
function readGroup(
  { children, outputs }: GroupLinks,
  g: number,
  pageCount: number,
  t: Omit<ClusterStructureIndex, 'roots'>,
) {
  let at = t.childOffsets[g]
  for (const child of children) {
    if (!(child >= 0 && child < pageCount)) throw new Error(`Group ${g} references an unknown page`)
    if (t.owners[child] >= 0) throw new Error(`Page ${child} belongs to two groups`)
    t.owners[child] = g
    t.children[at++] = child
  }
  at = t.outputOffsets[g]
  for (const output of outputs) {
    if (!(output >= 0 && output < pageCount))
      throw new Error(`Group ${g} references an unknown page`)
    if (t.sources[output] >= 0) throw new Error(`Page ${output} is produced by two groups`)
    t.sources[output] = g
    t.outputs[at++] = output
  }
}

/**
 * Group links of a primitive's manifest, flattened (`groupIndex`): none for one of no group. A
 * group without an error or bounds is refused: the cut compares each cluster's own.
 */
export function structureIndex(
  structure: ClusterStructure | null | undefined,
  pageCount: number,
): ClusterStructureIndex | undefined {
  if (!structure || !Array.isArray(structure.groups) || !Array.isArray(structure.roots))
    return undefined
  structure.groups.forEach(({ error, sphere }, g) => {
    if (!(error >= 0) || !Array.isArray(sphere) || sphere.length !== 4)
      throw new Error(`Group ${g} without error or bounds`)
  })
  return groupIndex(structure.groups, structure.roots, pageCount)
}

/**
 * The links of `groups` over the clusters of a primitive, flattened once and shared by every
 * instance of it: which group produced a cluster and which group replaces it, `roots` those nothing
 * does; none without a group.
 */
export function groupIndex(
  groups: readonly GroupLinks[],
  roots: readonly number[],
  pageCount: number,
): ClusterStructureIndex | undefined {
  const groupCount = groups.length
  if (!groupCount) return undefined
  const childOffsets = new Int32Array(groupCount + 1),
    outputOffsets = new Int32Array(groupCount + 1)
  for (let g = 0; g < groupCount; g++) {
    childOffsets[g + 1] = childOffsets[g] + groups[g].children.length
    outputOffsets[g + 1] = outputOffsets[g] + groups[g].outputs.length
  }
  const tables = {
    groupCount,
    childOffsets,
    children: new Int32Array(childOffsets[groupCount]),
    outputOffsets,
    outputs: new Int32Array(outputOffsets[groupCount]),
    sources: new Int32Array(pageCount).fill(-1),
    owners: new Int32Array(pageCount).fill(-1),
    roots,
  }
  groups.forEach((group, g) => readGroup(group, g, pageCount, tables))
  for (const root of roots)
    if (!(root >= 0 && root < pageCount && tables.owners[root] < 0))
      throw new Error('Invalid structure root')
  return tables
}
