/**
 * ONE HLOD CELL'S HEAD, READ ALONE (docs/FORMAT.md, World HLOD, version 41).
 *
 * A head is one range of `world-roots.bin`: the cell's records, its rows, then its root bundles.
 * `readWorldRootsHead` decodes the records into the same `WorldRootsCell` a cache of one DAG is cut
 * into (`worldRootsCell.ts`): one runtime path follows, whatever the cache. Every rank is the
 * cell's own, so nothing else is read. A record that breaks its contract is refused,
 * `INVALID_CACHE`, the cell and the field named: a bad head is its cell's failure, not the world's.
 *
 * Cost: one walk of the records; held, what `worldRootsCell.ts` holds a cluster, a group and a node.
 */
import { CULLING_STRIDE, WORLD_ROOTS_ROW_BYTES } from '../contracts/writtenFormats.ts'
import { hexOfBytes } from '../../../math/src/scalar/hex.ts'
import { uint64FromWords } from '../../../math/src/scalar/uint64.ts'
import { CELL_CLUSTER, CELL_GROUP, type WorldRootsCell } from './worldRootsCell.ts'
import { nodeCells } from './worldRootsCellNodes.ts'
import type { WorldRootsEntry } from './worldRootsIndex.ts'
import { refuseWorldRoots, type WorldRootsBundle } from './worldRoots.ts'
import { WORLD_HEADS_VERSION, below, openRecords } from './worldRootsTable.ts'

/** Bytes of a cell's header and of each of its records (`cell_records.rs`). */
const [HEADER, BUNDLE, CLUSTER, GROUP, NODE] = [64, 56, 188, 64, CULLING_STRIDE * 8]

/** A cell's records opened: where each lies, how many, and the refusal that names the cell. */
type Opened = ReturnType<typeof openHead>

function openHead(bytes: Uint8Array, entry: WorldRootsEntry) {
  const refuse = (what: string): never => refuseWorldRoots(`HLOD cell ${entry.cell} ${what}`)
  const { bundles, rootBundles, clusters, groups, nodes, rows, recordBytes, head } = entry
  const bundlesAt = HEADER,
    clustersAt = bundlesAt + bundles * BUNDLE,
    groupsAt = clustersAt + clusters * CLUSTER,
    nodesAt = groupsAt + groups * GROUP,
    poolAt = nodesAt + nodes * NODE
  if (bytes.byteLength !== recordBytes && bytes.byteLength !== head.bytes) refuse('head length')
  const records = bytes.subarray(0, recordBytes)
  const file = openRecords(
    records,
    'WRTC',
    HEADER,
    (word) => {
      if (word(8) !== entry.cell) refuse(`head names HLOD cell ${word(8)}`)
      const stated = [bundles, rootBundles, clusters, groups, nodes, rows]
      if (stated.some((count, k) => word(12 + 4 * k) !== count)) refuse('head counts')
      if (poolAt + word(44) * 4 !== recordBytes) refuse('records length')
      return poolAt
    },
    [WORLD_HEADS_VERSION],
  )
  return {
    ...file,
    ...{ records, entry, refuse, clusters, nodes, bundlesAt },
    clusterAt: (cluster: number) => clustersAt + cluster * CLUSTER,
    groupAt: (group: number) => groupsAt + group * GROUP,
    nodeAt: (node: number) => nodesAt + node * NODE,
  }
}

/** The cell's bundles, each laid where the last ended — its rows', the last record, first after the
 *  records —, its pages' needing only its pages'. */
function readBundles({ records, word, list, entry, refuse, bundlesAt }: Opened) {
  const { bundles: count, rootBundles, rows, head, recordBytes } = entry,
    pages = rows > 0 ? count - 1 : count,
    rowsEnd = recordBytes + rows * WORLD_ROOTS_ROW_BYTES
  let end = rowsEnd,
    clusters = 0
  const bundles = Array.from({ length: count }, (_, rank): WorldRootsBundle => {
    const at = bundlesAt + rank * BUNDLE,
      [bytes, held, dependencies] = [word(at + 8), word(at + 12), list(at + 16)],
      from = uint64FromWords(word(at), word(at + 4))
    if (rank < pages) {
      if (from !== end) refuse(`bundle ${rank} is not the next range`)
      if (held === 0) refuse(`bundle ${rank} of no page`)
      end += bytes
      if (rank === rootBundles - 1 && end !== head.bytes) refuse('root bundles do not end its head')
    } else if (from !== recordBytes || bytes !== rowsEnd - recordBytes || held !== 0)
      refuse('rows bundle')
    if (!below(dependencies, pages)) refuse(`bundle ${rank} dependencies`)
    clusters += held
    return {
      ...{ offset: head.offset + from, bytes, count: held, dependencies: [...dependencies] },
      sha256: hexOfBytes(records.subarray(at + 24, at + BUNDLE)),
    }
  })
  if (rootBundles === 0 && head.bytes !== rowsEnd) refuse('head past its rows')
  if (clusters !== entry.clusters) refuse(`bundles of ${clusters} clusters`)
  return bundles
}

/** Refuses cluster `cluster`, its numbers `m` from `at`, unless its error, its replacement's, its
 *  balls and its box are measures. */
function checkMeasures({ refuse }: Opened, cluster: number, m: Float64Array, at: number) {
  const { lodError, parentError, sphere, parentSphere, min, max } = CELL_CLUSTER,
    root = Number.isNaN(m[at + parentError])
  const ball = (from: number) =>
    [0, 1, 2, 3].every((k) => Number.isFinite(m[at + from + k])) && m[at + from + 3] >= 0
  if (!(m[at + lodError] >= 0)) refuse(`cluster ${cluster} error`)
  if (!root && !(m[at + parentError] >= m[at + lodError])) refuse(`cluster ${cluster} parent error`)
  if (!ball(sphere) || (!root && !ball(parentSphere))) refuse(`cluster ${cluster} sphere`)
  for (let k = 0; k < 3; k++)
    if (!(m[at + min + k] <= m[at + max + k])) refuse(`cluster ${cluster} bounds`)
}

/** The clusters' columns (`CELL_CLUSTER`), in the order their bundles hold their pages: each page
 *  laid where the last ended, filling its bundle exactly. */
function readClusters(file: Opened, bundles: readonly WorldRootsBundle[]) {
  const { words: W, measures: M, page: PAGE, bundle: BUNDLE_WORD, offset: OFFSET } = CELL_CLUSTER,
    { clusters: count, word, view, refuse } = file
  const words = new Uint32Array(W * count),
    measures = new Float64Array(M * count)
  let [bundle, held, end] = [0, 0, 0]
  for (let cluster = 0; cluster < count; cluster++) {
    const from = file.clusterAt(cluster),
      at = W * cluster
    for (let k = 0; k < PAGE; k++) words[at + k] = word(from + 4 * k)
    for (let k = PAGE; k < W; k++) words[at + k] = word(from + 160 + 4 * (k - PAGE))
    for (let k = 0; k < M; k++) measures[M * cluster + k] = view.getFloat64(from + 32 + 8 * k, true)
    if (held === bundles[bundle].count) [bundle, held, end] = [bundle + 1, 0, 0]
    if (words[at + BUNDLE_WORD] !== bundle) refuse(`cluster ${cluster} bundle`)
    if (words[at + OFFSET] !== end || words[at + PAGE] === 0) refuse(`cluster ${cluster} page`)
    held++
    end += words[at + PAGE]
    if (held === bundles[bundle].count && end !== bundles[bundle].bytes)
      refuse(`bundle ${bundle} is not its pages`)
    checkMeasures(file, cluster, measures, M * cluster)
  }
  return { count, words, measures }
}

/** The groups' columns (`CELL_GROUP`) and the clusters they name. */
function readGroups({ entry, clusters, word, view, list, groupAt, refuse }: Opened) {
  const { words: W, measures: M } = CELL_GROUP,
    { groups: count } = entry
  const words = new Uint32Array(W * count),
    measures = new Float64Array(M * count)
  const lists = Array.from({ length: count }, (_, group) =>
    [4, 12].map((at) => list(groupAt(group) + at)),
  )
  const members = new Uint32Array(lists.flat().reduce((sum, { length }) => sum + length, 0))
  let end = 0
  lists.forEach((named, group) => {
    const from = groupAt(group)
    words[W * group] = word(from)
    named.forEach((ranks, k) => {
      if (ranks.length === 0 || !below(ranks, clusters)) refuse(`group ${group} members`)
      words.set([end, ranks.length], W * group + 1 + 2 * k)
      members.set(ranks, end)
      end += ranks.length
    })
    for (let k = 0; k < M; k++) {
      const value = view.getFloat64(from + 24 + 8 * k, true)
      if (!Number.isFinite(value)) refuse(`group ${group} error and sphere`)
      measures[M * group + k] = value
    }
  })
  return { count, words, measures, members }
}

/** The cell's culling nodes, node 0 its root: every one under one node, every cluster in one leaf
 *  (`nodeCells`), each measure a number. */
function readNodes(file: Opened) {
  const { nodes: count, clusters, view, nodeAt, refuse } = file
  if (count > 0) nodeCells(file, new Int32Array(clusters))
  const nodes = new Float64Array(CULLING_STRIDE * count)
  for (let k = 0; k < nodes.length; k++) {
    nodes[k] = view.getFloat64(nodeAt(0) + 8 * k, true)
    if (!Number.isFinite(nodes[k])) refuse(`culling node ${Math.floor(k / CULLING_STRIDE)}`)
  }
  return nodes
}

/**
 * The records of the HLOD cell `entry` names (`readWorldRootsPage`), out of `bytes`: its head, or
 * the records that open it. `worldActors` counts the world's (`WorldRootsHeader`). Its bundles are
 * placed in the binary, and `bundleRanks` names them in the world, counted cell after cell.
 */
export function readWorldRootsHead(
  bytes: Uint8Array,
  entry: WorldRootsEntry,
  worldActors: number,
): WorldRootsCell {
  const file = openHead(bytes, entry),
    { word, pool, refuse } = file,
    { rows, rootBundles } = entry
  const bundles = readBundles(file),
    [objects, actors, first] = [word(36), word(40), word(48)]
  if (objects + actors > pool.length) refuse('objects past its pool')
  const actorsAt = pool.length - actors,
    own = pool.slice(actorsAt)
  if (!below(own, worldActors)) refuse('world actors')
  const last = bundles.length - 1
  return {
    bundles,
    bundleRanks: Uint32Array.from(bundles, (_, k) => first + k),
    roots: [...Array(rootBundles).keys(), ...(rows > 0 ? [last] : [])],
    rows: { bundle: rows > 0 ? last : -1, count: rows },
    clusters: readClusters(file, bundles),
    groups: readGroups(file),
    nodes: readNodes(file),
    objects: pool.slice(actorsAt - objects, actorsAt),
    worldActors: own,
  }
}
