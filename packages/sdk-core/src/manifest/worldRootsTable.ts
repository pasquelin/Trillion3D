/**
 * The world HLOD's records (docs/FORMAT.md, World HLOD): `world-roots.table` and
 * `world-roots.dag`, read straight from their bytes, as the cook writes them
 * (`chain/records.rs`). Never one string of the whole world, which a JavaScript
 * engine refuses past 512 MiB: the open world's table weighed 866 MiB as JSON. A record is read at
 * its rank when asked, as a page is viewed in its bundle; only the bundles, a few thousand, are
 * read whole. A file that breaks its contract is refused whole, `INVALID_CACHE`.
 */
import { NO_INDEX } from '../../../math/src/constants.ts'
import { uint64FromWords } from '../../../math/src/scalar/uint64.ts'
import { hexOfBytes } from '../../../math/src/scalar/hex.ts'
import { wordsOf } from '../runtime/ownBuffer.ts'
import type { ClusterGroup, CullingHierarchy } from '../contracts/geometry.ts'
import {
  CHAIN_ACTOR,
  WORLD_ROOTS_BIN,
  refuseWorldRoots,
  type WorldRoots,
  type WorldRootsCluster,
  type WorldRootsPageFacts,
} from './worldRoots.ts'
// The products' version this reader knows, the compiler's: another is refused. A culling node is
// `CULLING_STRIDE` `f64` (`page-codec-wasm/src/culling.rs`); an actor's row, `WORLD_ROOTS_ROW_BYTES`
// bytes (`hlod/chain/builds/instanced.rs`).
import {
  CULLING_STRIDE,
  WORLD_ROOTS_ROW_BYTES,
  WORLD_ROOTS_VERSION,
} from '../contracts/writtenFormats.ts'

/** The versions this reader reads: the compiler's; 39, whose rows hang under the scene root
 *  (`rowLayout`); and 36 to 38, laid out as one another (37 only adds the fallback meshes an
 *  instanced layer without cluster DAG names, 38 only measures a closing's distances to long thin
 *  triangles as the CPU does), whose cells name no object: a cache cooked before them reads with
 *  none (`tableLayout`). */
const WORLD_ROOTS_READABLE_VERSIONS: readonly number[] = [36, 37, 38, 39, WORLD_ROOTS_VERSION]

/** Bytes of each record (`records.rs`, `dag_records.rs`). */
const [BUNDLE, PAGE, WORLD_ACTOR] = [56, 24, 8]
/** Where a row's track lies, after its mesh: the item of the animation banks it plays (`NO_INDEX`
 *  for none). */
const ROW_TRACK = 4
/** A row's flag: the node it hangs under is its animation source. */
const ROW_SOURCE = 1
/** A row's layout by its table's version: its bytes, then where its words lie after its mesh and
 *  track — from 40 the core node it hangs under (`NO_INDEX`: the scene root) and its flags; none
 *  before, every row under the scene root — and where its sixteen `f64` of matrix start. */
const rowLayout = (version: number) =>
  version >= 40
    ? { bytes: WORLD_ROOTS_ROW_BYTES, parent: 8, flags: 12, matrix: 16 }
    : { bytes: 136, parent: -1, flags: -1, matrix: 8 }
/** The table's layout by its version: its header's bytes, each HLOD cell's, and whether its header
 *  counts the world actors and its cells name their objects — from 39; 36 to 38 name none, their
 *  header four bytes and their cells sixteen shorter —, and its rows' bytes (`rowLayout`). */
const tableLayout = (version: number) => ({
  ...(version >= 39
    ? { header: 68, cell: 140, objects: true }
    : { header: 64, cell: 124, objects: false }),
  row: rowLayout(version).bytes,
})
type TableLayout = ReturnType<typeof tableLayout>
const [DAG_HEADER, CLUSTER, GROUP, NODE] = [24, 188, 64, CULLING_STRIDE * 8]

/** `bytes`' view, its `u32` words, and its pool from where `poolAt` reads it starts: `poolAt`
 *  refuses a file its records do not fill exactly. */
function opened(
  bytes: Uint8Array,
  magic: string,
  header: number,
  poolAt: (word: (at: number) => number) => number,
) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = (at: number) => view.getUint32(at, true)
  if (
    bytes.byteLength < header ||
    String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== magic
  )
    refuseWorldRoots(`not a ${magic} file`)
  if (!WORLD_ROOTS_READABLE_VERSIONS.includes(word(4))) refuseWorldRoots(`version ${word(4)}`)
  const poolStart = poolAt(word)
  // Aligned it is viewed in place; a caller's unaligned view is copied once.
  const pool = wordsOf(bytes, poolStart)
  /** The list a record names at `at`: its first word and its length, inside the pool. */
  const list = (at: number) => {
    const first = word(at),
      count = word(at + 4)
    if (first + count > pool.length) refuseWorldRoots(`a list at ${at} past the pool`)
    return pool.subarray(first, first + count)
  }
  /** The text a record names at `at`: its first word and its length in bytes, its UTF-8 in the
   *  pool from that word. */
  const text = (at: number) => {
    const first = poolStart + word(at) * 4,
      end = first + word(at + 4)
    if (end > poolStart + pool.length * 4) refuseWorldRoots(`a text at ${at} past the pool`)
    try {
      return utf8.decode(bytes.subarray(first, end))
    } catch {
      return refuseWorldRoots(`a text at ${at} is not UTF-8`)
    }
  }
  return { view, word, pool, list, text }
}

const utf8 = new TextDecoder('utf-8', { fatal: true })

const below = (values: Uint32Array, end: number) => values.every((value) => value < end)

/** A record's word as an index, `-1` for the word that names nothing (`NO_INDEX`). */
const indexOf = (word: number) => (word === NO_INDEX ? -1 : word)

type Opened = ReturnType<typeof opened>

/** The table's bundles, each laid where the last ended from the binary's start and naming only
 *  bundles of the table, and the end of the last. */
function tableBundles(bytes: Uint8Array, { word, list }: Opened, count: number, header: number) {
  let end = 0
  const bundles = Array.from({ length: count }, (_, rank) => {
    const at = header + rank * BUNDLE,
      dependencies = list(at + 16)
    if (uint64FromWords(word(at), word(at + 4)) !== end)
      refuseWorldRoots(`bundle ${rank} is not the next range`)
    if (!below(dependencies, count)) refuseWorldRoots(`bundle ${rank} dependencies`)
    const offset = end
    end += word(at + 8)
    const sha256 = hexOfBytes(bytes.subarray(at + 24, at + BUNDLE))
    return {
      offset,
      bytes: word(at + 8),
      sha256,
      count: word(at + 12),
      dependencies: [...dependencies],
    }
  })
  return { bundles, end }
}

/** The table's pages at `at`, `count` of them, read at their records. */
function tablePages({ view, word }: Opened, at: number, count: number): WorldRoots['pages'] {
  return {
    count,
    at(page) {
      const record = at + page * PAGE
      const [bundle, offset, level, bytes] = [0, 4, 8, 12].map((k) => word(record + k))
      return { bundle, offset, bytes, level, lodError: view.getFloat64(record + 16, true) }
    },
  }
}

/** The columns the HLOD chain is read into, one entry a cell. */
const newChain = (hlodCount: number) => ({
  parent: new Int32Array(hlodCount),
  level: new Uint8Array(hlodCount),
  actorLevel: new Uint16Array(hlodCount),
  grid: new Uint16Array(hlodCount),
  rung: new Uint8Array(hlodCount),
  actor: new Uint8Array(hlodCount),
  bounds: new Float64Array(6 * hlodCount),
  content: new Float64Array(6 * hlodCount),
})

/** What reading a cell needs: the table, where its cells start and their stride, and the columns it
 *  fills. */
interface HlodRead {
  file: Opened
  hlodAt: number
  cellBytes: number
  rowBytes: number
  bundleCount: number
  hlodCount: number
  bundles: ReturnType<typeof tableBundles>['bundles']
  chain: ReturnType<typeof newChain>
  rows: { bundle: Int32Array; count: Uint32Array }
}

/** The HLOD cell `cell`: its bundles are returned, its chain entry and its rows are filled in. */
function readHlodCell(
  cell: number,
  { file, hlodAt, cellBytes, rowBytes, bundleCount, hlodCount, bundles, chain, rows }: HlodRead,
) {
  const { word, list } = file
  const at = hlodAt + cell * cellBytes,
    held = list(at)
  if (!below(held, bundleCount)) refuseWorldRoots(`HLOD cell ${cell} bundles`)
  // Its actor's rows: one of its bundles, `rowBytes` a row (`records.rs`, `rowLayout`), or none.
  const own = word(at + 20)
  rows.bundle[cell] = indexOf(own)
  rows.count[cell] = word(at + 24)
  const sized = own === NO_INDEX ? rows.count[cell] === 0 : held.includes(own)
  if (!sized || (own !== NO_INDEX && bundles[own].bytes !== rows.count[cell] * rowBytes))
    refuseWorldRoots(`HLOD cell ${cell} rows`)
  // The level in the low 8 bits, whether its actor asks a warm-up in the next bit, the level of
  // its cell on its grid in the next 7, the grid in the high 16, then its actor's HLOD level
  // (`records.rs`); an actor built is one whose bundles hold roots or that places rows.
  const parent = word(at + 8),
    level = word(at + 12) & 0xff,
    warmup = (word(at + 12) >>> 8) & 1,
    grid = word(at + 12) >>> 16
  chain.rung[cell] = (word(at + 12) >>> 9) & 0x7f
  // A cell's actor lies in a cell of a coarser grid, after it in the chain.
  if (parent !== NO_INDEX && (parent <= cell || parent >= hlodCount))
    refuseWorldRoots(`HLOD cell ${cell} parent`)
  chain.parent[cell] = indexOf(parent)
  chain.level[cell] = level
  chain.actorLevel[cell] = word(at + 16)
  chain.grid[cell] = grid
  const built = held.length > 0 || rows.count[cell] > 0
  chain.actor[cell] = built ? CHAIN_ACTOR.built | (warmup && CHAIN_ACTOR.warmup) : 0
  for (let k = 0; k < 6; k++) {
    chain.bounds[6 * cell + k] = file.view.getFloat64(at + 28 + 8 * k, true)
    chain.content[6 * cell + k] = file.view.getFloat64(at + 76 + 8 * k, true)
  }
  return [...held]
}

/** The objects each of the `hlodCount` HLOD cells at `hlodAt` holds itself, their lists run end to
 *  end (`WorldRoots.objects`), each world actor's rank below `actorCount`; none in a table whose
 *  cells name none (`TableLayout`). */
function readObjects(
  { list }: Opened,
  [hlodAt, { cell: cellBytes, objects }]: [number, TableLayout],
  [hlodCount, actorCount]: [number, number],
): WorldRoots['objects'] {
  const nodeStart = new Uint32Array(hlodCount + 1),
    actorStart = new Uint32Array(hlodCount + 1)
  const lists = Array.from({ length: objects ? hlodCount : 0 }, (_, cell) => {
    const at = hlodAt + cell * cellBytes,
      [nodes, actors] = [list(at + 124), list(at + 132)]
    if (!below(actors, actorCount)) refuseWorldRoots(`HLOD cell ${cell} world actors`)
    nodeStart[cell + 1] = nodeStart[cell] + nodes.length
    actorStart[cell + 1] = actorStart[cell] + actors.length
    return { nodes, actors }
  })
  const nodes = new Uint32Array(nodeStart[hlodCount]),
    actors = new Uint32Array(actorStart[hlodCount])
  lists.forEach((own, cell) => {
    nodes.set(own.nodes, nodeStart[cell])
    actors.set(own.actors, actorStart[cell])
  })
  return { nodeStart, nodes, actorStart, actors }
}

/** The counts a table's header names past its version — bundles, pages, HLOD cells, world actors
 *  (none before 39) — and its pool's length in words, read by `word` as `layout` lays them. */
function tableCounts(word: (at: number) => number, { objects }: TableLayout) {
  const [bundles, pages, cells] = [8, 12, 16].map(word)
  return { bundles, pages, cells, actors: objects ? word(20) : 0, pool: word(objects ? 24 : 20) }
}

/**
 * `bytes` as a world-roots table, or `INVALID_CACHE`: its magic and version, its records filling
 * it, its bundles laid end to end from the binary's start, every bundle an HLOD cell or a
 * dependency names one of the table, and every world actor a cell names one of its list.
 */
export function readWorldRoots(bytes: Uint8Array): WorldRoots {
  const file = opened(bytes, 'WRTB', tableLayout(0).header, (w) => {
    const layout = tableLayout(w(4)),
      n = tableCounts(w, layout)
    const records = n.bundles * BUNDLE + n.pages * PAGE + n.cells * layout.cell
    const end = layout.header + records + n.actors * WORLD_ACTOR
    if (end + n.pool * 4 !== bytes.byteLength) refuseWorldRoots('table length')
    return end
  })
  const { word } = file,
    layout = tableLayout(word(4)),
    n = tableCounts(word, layout),
    // The binary's length and digest, after the pool's length.
    payloadAt = layout.objects ? 28 : 24
  const pagesAt = layout.header + n.bundles * BUNDLE,
    hlodAt = pagesAt + n.pages * PAGE,
    actorsAt = hlodAt + n.cells * layout.cell
  const { bundles, end } = tableBundles(bytes, file, n.bundles, layout.header)
  const payloadBytes = uint64FromWords(word(payloadAt), word(payloadAt + 4))
  if (payloadBytes !== end) refuseWorldRoots('payload')
  const chain = newChain(n.cells)
  const rows = { bundle: new Int32Array(n.cells), count: new Uint32Array(n.cells) }
  const [bundleCount, hlodCount] = [n.bundles, n.cells],
    [cellBytes, rowBytes] = [layout.cell, layout.row]
  const read = { file, hlodAt, cellBytes, rowBytes, bundleCount, hlodCount, bundles, chain, rows }
  const hlod = Array.from({ length: hlodCount }, (_, cell) => readHlodCell(cell, read))
  return {
    version: word(4),
    payload: {
      url: WORLD_ROOTS_BIN,
      sha256: hexOfBytes(bytes.subarray(payloadAt + 8, layout.header)),
      bytes: payloadBytes,
    },
    bundles,
    pages: tablePages(file, pagesAt, n.pages),
    hlod,
    chain,
    rows,
    objects: readObjects(file, [hlodAt, layout], [n.cells, n.actors]),
    worldActors: Array.from({ length: n.actors }, (_, rank) =>
      file.text(actorsAt + rank * WORLD_ACTOR),
    ),
  }
}

/**
 * The `count` rows of an actor its rows bundle's `bytes` hold (`WorldRoots.rows`), laid out as the
 * table of `version` lays them (`rowLayout`), read as its cell holds it, or `INVALID_CACHE` for
 * bytes of another length: each its mesh's rank (`mesh`), the item of the scene's animation banks
 * it plays (`track`, -1 for none: an instanced skinned object standing as itself, its matrix then
 * its skin frame's world), the core node it hangs under (`parent`, -1 for the scene root: an object
 * that moves hangs where its cell row does) and whether that node's host mesh is its animation
 * source (`source`, 1), and its matrix there — its world under the scene root —, sixteen numbers
 * from `16 · row` (`matrix`).
 */
export function actorRows(bytes: Uint8Array, count: number, version = WORLD_ROOTS_VERSION) {
  const at = rowLayout(version)
  if (bytes.byteLength !== count * at.bytes) refuseWorldRoots(`${count} rows in ${bytes.length}`)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const mesh = new Uint32Array(count),
    track = new Int32Array(count),
    parent = new Int32Array(count).fill(-1),
    source = new Uint8Array(count),
    matrix = new Float64Array(16 * count)
  for (let row = 0; row < count; row++) {
    const byte = row * at.bytes
    mesh[row] = view.getUint32(byte, true)
    track[row] = indexOf(view.getUint32(byte + ROW_TRACK, true))
    if (at.parent >= 0) {
      parent[row] = indexOf(view.getUint32(byte + at.parent, true))
      source[row] = view.getUint32(byte + at.flags, true) & ROW_SOURCE
    }
    for (let v = 0; v < 16; v++)
      matrix[16 * row + v] = view.getFloat64(byte + at.matrix + 8 * v, true)
  }
  return { mesh, track, parent, source, matrix }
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

/** `bytes` opened as the world DAG, or `INVALID_CACHE`: its counts, where each record lies, and its
 *  reads. */
export function openWorldRootsDag(bytes: Uint8Array) {
  const file = opened(bytes, 'WRTD', DAG_HEADER, (w) => {
    const records = DAG_HEADER + w(8) * CLUSTER + w(12) * GROUP + w(20) * NODE
    if (records + w(16) * 4 !== bytes.byteLength) refuseWorldRoots('DAG length')
    if (w(8) > 0 && w(20) === 0) refuseWorldRoots('a DAG without its culling hierarchy')
    return records
  })
  const [clusters, groups, nodes] = [8, 12, 20].map(file.word)
  const groupsAt = DAG_HEADER + clusters * CLUSTER,
    nodesAt = groupsAt + groups * GROUP
  return {
    ...file,
    ...{ clusters, groups, nodes },
    clusterAt: (cluster: number) => DAG_HEADER + cluster * CLUSTER,
    groupAt: (group: number) => groupsAt + group * GROUP,
    nodeAt: (node: number) => nodesAt + node * NODE,
  }
}

export type WorldRootsDag = ReturnType<typeof openWorldRootsDag>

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
