// What a cooked law scene's world graph weighs, read off its cache, beside the engine's own
// counters: its cells, its clusters, the heaviest cell's records — what one region costs once each
// streams alone (`worldRootsCell.ts`) —, and, apart, the part of the scene tables its actors wear.
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { readJson } from '../../../scripts/git/repository-files.ts'
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  WORLD_ROOTS_BIN,
  WORLD_ROOTS_DAG,
  WORLD_ROOTS_FILE,
} from '../../../packages/sdk-core/src/manifest/worldRoots.ts'
import {
  cutWorldRoots,
  type WorldRootsCell,
} from '../../../packages/sdk-core/src/manifest/worldRootsCell.ts'
import {
  readWorldRootsHeader,
  readWorldRootsPage,
  standingChildren,
  type WorldRootsEntry,
  type WorldRootsRange,
} from '../../../packages/sdk-core/src/manifest/worldRootsIndex.ts'
import {
  RECORD_BYTES,
  SHARED_ROOTS_VERSION,
  readWorldRoots,
} from '../../../packages/sdk-core/src/manifest/worldRootsTable.ts'
import {
  SCENE_TABLES_FILE,
  type PreparedSceneTables,
} from '../../../packages/sdk-core/src/scene/core/tableContracts.ts'

/** The bytes `cell`'s records take, written alone as fixed-size records: 64 of header, its records
 *  (`RECORD_BYTES`), 4 a listed rank. */
function recordBytes({ bundles, clusters, groups, nodes, objects }: WorldRootsCell) {
  const needed = bundles.reduce((sum, { dependencies }) => sum + dependencies.length, 0),
    listed = needed + groups.members.length + objects.length
  return (
    64 +
    RECORD_BYTES.bundle * bundles.length +
    RECORD_BYTES.cluster * clusters.count +
    RECORD_BYTES.group * groups.count +
    nodes.byteLength +
    4 * listed
  )
}

const jsonBytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value))

/** The textures' ranks a material names, whatever its slots. */
function texturesOf(value: unknown, into: Set<number>) {
  if (typeof value !== 'object' || value === null) return
  for (const [key, held] of Object.entries(value))
    if (key === 'texture' && typeof held === 'number') into.add(held)
    else texturesOf(held, into)
}

/** The bytes of `tables` the world's actors wear: their list of materials, each material it names
 *  and each texture those name, once. */
function actorTableBytes({
  hlodMaterials,
  materials,
  textures,
}: Pick<PreparedSceneTables, 'hlodMaterials' | 'materials' | 'textures'>) {
  const worn = new Set(hlodMaterials),
    shown = new Set<number>()
  let bytes = jsonBytes(hlodMaterials)
  for (const rank of worn) {
    bytes += jsonBytes(materials[rank])
    texturesOf(materials[rank], shown)
  }
  for (const rank of shown) bytes += jsonBytes(textures[rank])
  return bytes
}

/** The weight of a world graph of `cells` cells and `clusters` clusters in `bytes` bytes, its
 *  heaviest cell's records of `largest`, the most clusters in one `largestClusters`. */
const weightOf = (
  { cells, clusters, bytes }: { cells: number; clusters: number; bytes: number },
  [largest, largestClusters]: [number, number],
  tables: Parameters<typeof actorTableBytes>[0],
) => ({
  'graph cells': cells,
  'graph clusters': clusters,
  'graph file bytes': bytes,
  'heaviest cell record bytes': largest,
  'most clusters in a cell': largestClusters,
  'actor table bytes': actorTableBytes(tables),
})

/** The weight of the world graph written one head a cell under `table`, read off its index alone,
 *  `read` a range of its binary: the table, the index, the world actors and each cell's records. */
function headsWeight(
  table: Uint8Array,
  read: (range: WorldRootsRange) => Uint8Array,
  tables: Parameters<typeof actorTableBytes>[0],
) {
  const header = readWorldRootsHeader(table),
    slots = [...header.slots],
    entries: WorldRootsEntry[] = []
  let [bytes, largest, largestClusters] = [table.byteLength + header.actors.bytes, 0, 0]
  for (const slot of slots) {
    const page = readWorldRootsPage(read(slot), slot, header)
    appendAll(slots, page.slots)
    appendAll(entries, page.entries)
    bytes += slot.bytes
    for (const { recordBytes, clusters } of page.entries) {
      bytes += recordBytes
      largest = Math.max(largest, recordBytes)
      largestClusters = Math.max(largestClusters, clusters)
    }
  }
  const standing = standingChildren(entries)
  for (const { cell, children } of entries)
    if (children !== (standing.get(cell) ?? 0))
      throw new Error(`HLOD cell ${cell} states ${children} children, not those the index holds`)
  return weightOf({ ...header, bytes }, [largest, largestClusters], tables)
}

/** The weight of the world graph `table` and `dag` hold, and of what its actors wear in `tables`. */
export function graphWeight(
  table: Uint8Array,
  dag: Uint8Array,
  tables: Parameters<typeof actorTableBytes>[0],
) {
  const cells = cutWorldRoots(readWorldRoots(table), dag)
  let [clusters, largest, largestClusters] = [0, 0, 0]
  for (let cell = 0; cell < cells.count; cell++) {
    const own = cells.at(cell)
    clusters += own.clusters.count
    largest = Math.max(largest, recordBytes(own))
    largestClusters = Math.max(largestClusters, own.clusters.count)
  }
  const bytes = table.byteLength + dag.byteLength
  return weightOf({ cells: cells.count, clusters, bytes }, [largest, largestClusters], tables)
}

/** The weight of the world graph of the cooked scene at `manifest`, whose `url` points into the
 *  cache's own folder; nothing for a scene without one. */
export function graphOf(manifest: string | null): Record<string, number> {
  if (manifest === null || !existsSync(manifest)) return {}
  const { url } = readJson(manifest) as { url: string }
  const folder = join(dirname(manifest), dirname(url)),
    read = (file: string) => readFileSync(join(folder, file))
  if (!existsSync(join(folder, WORLD_ROOTS_FILE))) return {}
  const table = read(WORLD_ROOTS_FILE),
    tables = JSON.parse(read(SCENE_TABLES_FILE).toString('utf8')) as PreparedSceneTables
  if (table.readUInt32LE(4) <= SHARED_ROOTS_VERSION)
    return graphWeight(table, read(WORLD_ROOTS_DAG), tables)
  const bin = openSync(join(folder, WORLD_ROOTS_BIN), 'r')
  try {
    const range = ({ offset, bytes }: WorldRootsRange) => {
      const held = new Uint8Array(bytes)
      readSync(bin, held, 0, bytes, offset)
      return held
    }
    return headsWeight(table, range, tables)
  } finally {
    closeSync(bin)
  }
}
