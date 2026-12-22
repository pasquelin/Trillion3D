/**
 * THE WORLD HLOD CUT INTO ONE SET OF RECORDS AN HLOD CELL.
 *
 * A cache of versions 36 to 40 holds one world DAG (`world-roots.dag`), its clusters, groups,
 * bundles and culling nodes named by world ranks. An HLOD cell's actor reaches no other: its
 * records stand alone. `cutWorldRoots` gives each cell its own, every rank counted from 0 inside
 * the cell in the order the world has them, so nothing a cell holds names another. A record that
 * reaches two cells is refused, `INVALID_CACHE`.
 *
 * The records lie in a few columns over the whole world, cell after cell; `at` views one cell's,
 * copying no cluster and making no object for one. Held, on a world of any size: 176 bytes a
 * cluster, 60 a group and 4 a member of it, 128 a node, 8 a bundle; the DAG's bytes are free once
 * cut. While it cuts, 9 bytes a cluster, 9 a node, 8 a group and 8 a bundle more. At 10⁶ objects of
 * two clusters each, no group and 1.33 nodes a cluster — a cooked district of actors without a
 * cluster DAG —, that is 2·10⁶ · (176 + 1.33 · 128) = 692 MB held, cut out of 716 MB of DAG.
 */
import { CULLING_STRIDE } from '../contracts/writtenFormats.ts'
import { filedByCell, type FiledByCell } from './filedByCell.ts'
import { cutCullingNodes } from './worldRootsCellNodes.ts'
import { refuseWorldRoots, type WorldRoots, type WorldRootsBundle } from './worldRoots.ts'
import { openWorldRootsDag, type WorldRootsDag } from './worldRootsTable.ts'

/** A cell's cluster: its `words` — its level, its triangles, its actor's rank (the world's: the
 *  material it wears), its bundle inside the cell and its offset there, then its page's seven facts
 *  (its bytes on disk, vertex and index counts, attribute flags, decoded bytes, bytes in the pool
 *  and place there) —, and its `measures` — its error and its
 *  replacement's (NaN for a root), its ball and its replacement's, its box. */
export const CELL_CLUSTER = {
  words: 12,
  level: 0,
  triangles: 1,
  material: 2,
  bundle: 3,
  offset: 4,
  page: 5,
  measures: 16,
  lodError: 0,
  parentError: 1,
  sphere: 2,
  parentSphere: 6,
  min: 10,
  max: 13,
} as const

/** A cell's group: its `words` — its level, then its children's and its outputs' first member and
 *  count in the cell's `members` —, and its `measures`, its error and its ball. */
export const CELL_GROUP = {
  words: 5,
  level: 0,
  children: 1,
  outputs: 3,
  measures: 5,
  error: 0,
  sphere: 1,
} as const

/** Copies the cluster whose record lies at `from` of `file` into the columns `words` and `measures`,
 *  at rank `at`: every version lays a cluster alike. */
export function copyCluster(
  { word, view }: Pick<WorldRootsDag, 'word' | 'view'>,
  from: number,
  { words, measures }: Pick<WorldRootsCell['clusters'], 'words' | 'measures'>,
  at: number,
) {
  const { words: W, measures: M, page: PAGE } = CELL_CLUSTER
  for (let k = 0; k < PAGE; k++) words[W * at + k] = word(from + 4 * k)
  for (let k = PAGE; k < W; k++) words[W * at + k] = word(from + 160 + 4 * (k - PAGE))
  for (let k = 0; k < M; k++) measures[M * at + k] = view.getFloat64(from + 32 + 8 * k, true)
}

/** Copies the measures of the group whose record lies at `from` of a file into the column `measures`,
 *  at rank `at`: every version lays a group alike. */
export function copyGroupMeasures(
  { view }: Pick<WorldRootsDag, 'view'>,
  from: number,
  measures: Float64Array,
  at: number,
) {
  const { measures: M } = CELL_GROUP
  for (let k = 0; k < M; k++) measures[M * at + k] = view.getFloat64(from + 24 + 8 * k, true)
}

/** What one HLOD cell's actor is made of: every rank is the cell's own, from 0. */
export type WorldRootsCell = {
  /** Its bundles in the binary's order, each needing only bundles of this list. */
  bundles: WorldRootsBundle[]
  /** Each bundle's rank in the world's table: what a hold of the table's bundles names it by. */
  bundleRanks: Uint32Array
  /** The bundles it holds while its actor is loaded, ascending (`WorldRoots.hlod`). */
  roots: number[]
  /** Its actor's rows: the bundle holding them, -1 for none, and their count. */
  rows: { bundle: number; count: number }
  /** Its clusters, laid as `CELL_CLUSTER` says, in the order its nodes' leaves name them. */
  clusters: { count: number; words: Uint32Array; measures: Float64Array }
  /** Its groups, laid as `CELL_GROUP` says, and the clusters they name. */
  groups: { count: number; words: Uint32Array; measures: Float64Array; members: Uint32Array }
  /** Its culling hierarchy, `CULLING_STRIDE` numbers a node (`cullingFields.ts`), node 0 its root;
   *  none for a cell of no cluster. */
  nodes: Float64Array
  /** The node ranks of the objects it holds itself (`WorldRoots.objects`). */
  objects: Uint32Array
}

/** Each cluster's cell, as its record names it. */
function clusterCells(dag: WorldRootsDag, cells: number) {
  const cellOf = new Int32Array(dag.clusters)
  for (let cluster = 0; cluster < dag.clusters; cluster++) {
    const cell = dag.word(dag.clusterAt(cluster) + 20)
    if (cell >= cells) refuseWorldRoots(`cluster ${cluster} in HLOD cell ${cell} of ${cells}`)
    cellOf[cluster] = cell
  }
  return cellOf
}

/** Each bundle's cell: the one of its clusters, or of the actor whose rows it holds. Refused: a
 *  bundle of two cells or of none, one that lists another count of clusters than it holds, one held
 *  by another cell, and one that needs a bundle of another. */
function bundleCells({ bundles, rows, hlod }: WorldRoots, dag: WorldRootsDag, cellOf: Int32Array) {
  const owner = new Int32Array(bundles.length).fill(-1),
    held = new Uint32Array(bundles.length)
  const claim = (bundle: number, cell: number) => {
    if (bundle >= bundles.length) refuseWorldRoots(`bundle ${bundle} of ${bundles.length}`)
    if (owner[bundle] >= 0 && owner[bundle] !== cell)
      refuseWorldRoots(`bundle ${bundle} spans HLOD cells ${owner[bundle]} and ${cell}`)
    owner[bundle] = cell
  }
  for (let cluster = 0; cluster < dag.clusters; cluster++) {
    const bundle = dag.word(dag.clusterAt(cluster) + 12)
    claim(bundle, cellOf[cluster])
    held[bundle]++
  }
  rows.bundle.forEach((bundle, cell) => bundle >= 0 && claim(bundle, cell))
  hlod.forEach((roots, cell) => {
    for (const bundle of roots) claim(bundle, cell)
  })
  bundles.forEach(({ count, dependencies }, bundle) => {
    if (owner[bundle] < 0) refuseWorldRoots(`bundle ${bundle} in no HLOD cell`)
    if (held[bundle] !== count)
      refuseWorldRoots(`bundle ${bundle} holds ${held[bundle]} clusters, not ${count}`)
    for (const needed of dependencies)
      if (owner[needed] !== owner[bundle])
        refuseWorldRoots(`bundle ${bundle} needs bundle ${needed} of another HLOD cell`)
  })
  return owner
}

/** The clusters' columns, each at its place, its bundle named inside its cell. */
function clusterColumns(dag: WorldRootsDag, clusters: FiledByCell, bundles: FiledByCell) {
  const { words: W, measures: M, bundle: BUNDLE } = CELL_CLUSTER
  const words = new Uint32Array(W * dag.clusters),
    measures = new Float64Array(M * dag.clusters)
  for (let cluster = 0; cluster < dag.clusters; cluster++) {
    const at = clusters.place[cluster]
    copyCluster(dag, dag.clusterAt(cluster), { words, measures }, at)
    const bundle = words[W * at + BUNDLE]
    words[W * at + BUNDLE] = bundles.place[bundle] - bundles.start[clusters.cellOf[cluster]]
  }
  return { words, measures }
}

/** Each group's cell, the one of every cluster it names, and how many it names. */
function groupCells(dag: WorldRootsDag, cellOf: Int32Array) {
  const cells = new Int32Array(dag.groups).fill(-1)
  let members = 0
  for (let group = 0; group < dag.groups; group++) {
    for (const list of [dag.list(dag.groupAt(group) + 4), dag.list(dag.groupAt(group) + 12)]) {
      members += list.length
      for (const cluster of list) {
        if (cluster >= dag.clusters) refuseWorldRoots(`group ${group} names cluster ${cluster}`)
        const cell = cellOf[cluster]
        if (cells[group] >= 0 && cells[group] !== cell)
          refuseWorldRoots(`group ${group} spans HLOD cells ${cells[group]} and ${cell}`)
        cells[group] = cell
      }
    }
    if (cells[group] < 0) refuseWorldRoots(`group ${group} names no cluster`)
  }
  return { cells, members }
}

/** The groups' columns, each at its place, the clusters it names counted inside its cell; cell
 *  `c`'s members lie from `memberStart[c]`. */
function groupColumns(dag: WorldRootsDag, clusters: FiledByCell, cells: number) {
  const { words: W, measures: M } = CELL_GROUP
  const owned = groupCells(dag, clusters.cellOf),
    filed = filedByCell(owned.cells, cells)
  const words = new Uint32Array(W * dag.groups),
    measures = new Float64Array(M * dag.groups),
    members = new Uint32Array(owned.members),
    memberStart = new Uint32Array(cells + 1)
  // The group at each place: the members are laid as the groups are, cell after cell.
  const groupOf = new Uint32Array(dag.groups)
  filed.place.forEach((at, group) => (groupOf[at] = group))
  let end = 0
  for (let cell = 0; cell < cells; cell++) {
    memberStart[cell] = end
    for (let at = filed.start[cell]; at < filed.start[cell + 1]; at++) {
      const from = dag.groupAt(groupOf[at])
      words[W * at] = dag.word(from)
      for (const [k, list] of [dag.list(from + 4), dag.list(from + 12)].entries()) {
        words[W * at + 1 + 2 * k] = end - memberStart[cell]
        words[W * at + 2 + 2 * k] = list.length
        for (const cluster of list) members[end++] = clusters.place[cluster] - clusters.start[cell]
      }
      copyGroupMeasures(dag, from, measures, at)
    }
  }
  memberStart[cells] = end
  return { start: filed.start, words, measures, members, memberStart }
}

/** The records of each HLOD cell of `table`, cut out of `dag`, the bytes of its
 *  `world-roots.dag`: `at` gives cell `cell`'s, a cell without an actor's empty. */
export function cutWorldRoots(table: WorldRoots, dag: Uint8Array) {
  const file = openWorldRootsDag(dag),
    cells = table.hlod.length
  const clusters = filedByCell(clusterCells(file, cells), cells),
    bundles = filedByCell(bundleCells(table, file, clusters.cellOf), cells)
  const groups = groupColumns(file, clusters, cells),
    nodes = cutCullingNodes(file, clusters, cells),
    columns = clusterColumns(file, clusters, bundles)
  const { objects } = table,
    { start: clusterStart } = clusters,
    { start: bundleStart, place: bundlePlace } = bundles
  const bundleAt = new Uint32Array(table.bundles.length)
  bundlePlace.forEach((at, bundle) => (bundleAt[at] = bundle))
  /** What `column` holds of cell `cell`, `stride` numbers a record filed by `start`. */
  const own = <C extends Uint32Array | Float64Array>(
    [column, stride]: [C, number],
    start: Uint32Array,
    cell: number,
  ) => column.subarray(stride * start[cell], stride * start[cell + 1]) as C
  return {
    count: cells,
    at(cell: number): WorldRootsCell {
      const local = (bundle: number) => bundlePlace[bundle] - bundleStart[cell]
      const rows = table.rows.bundle[cell]
      const { words: clusterWords, measures: clusterMeasures } = CELL_CLUSTER,
        { words: groupWords, measures: groupMeasures } = CELL_GROUP
      const bundleRanks = own([bundleAt, 1], bundleStart, cell)
      return {
        bundleRanks,
        bundles: Array.from(bundleRanks, (bundle) => ({
          ...table.bundles[bundle],
          dependencies: table.bundles[bundle].dependencies.map(local),
        })),
        roots: table.hlod[cell].map(local),
        rows: { bundle: rows < 0 ? -1 : local(rows), count: table.rows.count[cell] },
        clusters: {
          count: clusterStart[cell + 1] - clusterStart[cell],
          words: own([columns.words, clusterWords], clusterStart, cell),
          measures: own([columns.measures, clusterMeasures], clusterStart, cell),
        },
        groups: {
          count: groups.start[cell + 1] - groups.start[cell],
          words: own([groups.words, groupWords], groups.start, cell),
          measures: own([groups.measures, groupMeasures], groups.start, cell),
          members: own([groups.members, 1], groups.memberStart, cell),
        },
        nodes: own([nodes.nodes, CULLING_STRIDE], nodes.start, cell),
        objects: own([objects.nodes, 1], objects.nodeStart, cell),
      }
    },
  }
}
