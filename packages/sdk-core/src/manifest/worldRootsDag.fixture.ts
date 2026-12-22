// The world DAG read whole, record by record: what the cut by HLOD cell (`worldRootsCell.ts`) is
// proved against, and what a cook's bytes hold for a test.
import { CULLING_STRIDE } from '../contracts/writtenFormats.ts'
import type { ClusterGroup, CullingHierarchy } from '../contracts/geometry.ts'
import { refuseWorldRoots } from './worldRoots.ts'
import { openWorldRootsDag } from './worldRootsTable.ts'

/** One world cluster as the cook publishes it (FORMAT.md, World HLOD), in rank order (`cluster` is
 *  its index, which the groups name): the fields the runtime cut projects, where its page lives —
 *  its `bundle` and `offset` in the binary —, and the HLOD cell whose switch shows it. The records' columns by cell are the engine's (`worldRootsCell.ts`). */
export type WorldRootsCluster = {
  cluster: number
  level: number
  lodError: number
  sphere: number[]
  parentError: number | null
  parentSphere: number[] | null
  min: number[]
  max: number[]
  triangles: number
  /** Its actor's rank: the flattened material it wears is the scene tables' `hlodMaterials` at
   *  that rank. */
  material: number
  bundle: number
  offset: number
  /** Its HLOD cell (`WorldRoots.hlod`), whose switch shows it, and whose level gives its HLOD
   *  layer (`WorldRoots.chain`). */
  hlod: number
  /** What its geometry page says of itself, as a primitive page's `geometry` does. */
  page: WorldRootsPageFacts
}

/** A world page's length on disk, vertex and index counts, attribute flags, decoded bytes, and the
 *  bytes it takes in the pool once installed and where it lies in its streaming page's place there
 *  (`pages.rs`). */
export type WorldRootsPageFacts = {
  bytes: number
  residentBytes: number
  residentOffset: number
  vertexCount: number
  indexCount: number
  flags: number
  uncompressedBytes: number
}

/** The page facts a cluster record holds at `at`. */
function pageFacts(view: DataView, at: number): WorldRootsPageFacts {
  const word = (k: number) => view.getUint32(at + k * 4, true)
  return {
    bytes: word(0),
    vertexCount: word(1),
    indexCount: word(2),
    flags: word(3),
    uncompressedBytes: word(4),
    residentBytes: word(5),
    residentOffset: word(6),
  }
}

const below = (values: Uint32Array, end: number) => values.every((value) => value < end)

/**
 * `bytes` as the world DAG, or `INVALID_CACHE`: every world cluster in the cook's rank, in the
 * shape the world stream reads (`WorldRootsCluster`), the group list, its children and outputs
 * naming clusters of the DAG, and the world's culling hierarchy, its nodes naming ranges of those
 * ranks (the cook ranks the clusters in its order, `chain/merge.rs`).
 */
export function readWorldRootsDag(bytes: Uint8Array) {
  const dag = openWorldRootsDag(bytes),
    { view, word, list, clusters: clusterCount } = dag
  const floats = (at: number, count: number) =>
    Array.from({ length: count }, (_, i) => view.getFloat64(at + i * 8, true))
  const clusters: WorldRootsCluster[] = Array.from({ length: clusterCount }, (_, cluster) => {
    const at = dag.clusterAt(cluster),
      parentError = view.getFloat64(at + 40, true),
      parentSphere = floats(at + 80, 4)
    return {
      cluster,
      level: word(at),
      lodError: view.getFloat64(at + 32, true),
      sphere: floats(at + 48, 4),
      parentError: Number.isNaN(parentError) ? null : parentError,
      parentSphere: Number.isNaN(parentSphere[0]) ? null : parentSphere,
      min: floats(at + 112, 3),
      max: floats(at + 136, 3),
      triangles: word(at + 4),
      material: word(at + 8),
      bundle: word(at + 12),
      offset: word(at + 16),
      hlod: word(at + 20),
      page: pageFacts(view, at + 160),
    }
  })
  const groups: ClusterGroup[] = Array.from({ length: dag.groups }, (_, group) => {
    const at = dag.groupAt(group)
    const [children, outputs] = [list(at + 4), list(at + 12)]
    if (!below(children, clusterCount) || !below(outputs, clusterCount))
      refuseWorldRoots(`group ${group}`)
    const [error, ...sphere] = floats(at + 24, 5)
    return { level: word(at), error, sphere, children: [...children], outputs: [...outputs] }
  })
  const culling: CullingHierarchy = {
    stride: CULLING_STRIDE,
    count: dag.nodes,
    nodes: floats(dag.nodeAt(0), dag.nodes * CULLING_STRIDE),
  }
  return { clusters, groups, culling }
}
