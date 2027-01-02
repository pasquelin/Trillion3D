/**
 * THE WORLD'S HLOD: ITS TABLE, ITS DAG, AND THE BUNDLES ITS HLOD CELLS HOLD.
 *
 * The compiler builds the world's HLOD chain, HLOD 1 to 3 (`world-roots.table`,
 * docs/FORMAT.md, World HLOD), its records read straight from their bytes, never one string of the
 * whole world. Nothing is held for good: an HLOD cell holds the bundles of its actor's roots — pinned
 * in the session's page cache — while its actor is loaded, and lets them go when it leaves
 * (`hold`, `worldBundles.ts`, `hlodCells.ts`), read through the
 * queue of the session drawing it (`bind`): an HLOD actor streams with the cell of its grid it
 * lies in, so its pages follow that cell's range; one always loaded is held always. A partitioned
 * world opens its DAG at load: the cut packs each cell's actor as a placement of its own (`dag`,
 * `../../frame/prepare/worldRoot.ts`). Every read — the table and the DAG whole, the bundles as
 * pages — goes through one page queue: the session's its load reads for, or — a world's model,
 * before any session — one of its own over the world's page cache; the table and the DAG are read
 * for their decode alone, never kept there (`readWhole`). The session reserves off its CPU budget
 * the DAG (`reserved`): the bundles held are the page cache's entries, counted there.
 */
import {
  WORLD_ROOTS_DAG,
  WORLD_ROOTS_FILE,
  type WorldRoots,
} from '../../../../sdk-core/src/manifest/worldRoots.ts'
import { readWorldRoots } from '../../../../sdk-core/src/manifest/worldRootsTable.ts'
import type { ClusterManifest } from '../../../../sdk-core/src/contracts/geometry.ts'
import type { PageSurface } from '../pages/surface.ts'
import { families } from '../../session/host/families.ts'
import { indexedWorldDag, worldRootDag, type WorldDag } from './worldHlod.ts'
import { hasHeads, openIndexedWorld } from './worldIndexed.ts'
import { createWorldBundles } from './worldBundles.ts'
import { pouredInSection, pouredInTable, type PouredBy } from './worldPoured.ts'
import { readWhole } from './worldRuns.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import type { PageQueue, StreamPage } from '../streaming/types.ts'

type Announced = { bytes: number; sha256: string }
/** The file `name` of the cache at `base` its manifest `files` announce, as the page a queue reads
 *  it whole by (`readWhole`); `undefined` for one it does not announce. */
function announcedFile(
  files: Record<string, Announced | undefined>,
  name: string,
  base: string,
): StreamPage | undefined {
  const announced = files[name]
  return announced && { url: new URL(name, base).href, ...announced }
}

/** The world's HLOD of `table`, its binary at the resolved `url`, its DAG file `dag` read whole by
 *  `read`: its cells' chain and each cell's actor in the engine's own shape (`worldRootDag`). */
async function openDag(
  table: WorldRoots,
  url: string,
  dag: StreamPage,
  read: (page: StreamPage) => Promise<Uint8Array>,
) {
  const { worldRootPages } = await families.worldStream.load()
  return worldRootDag(table, url, await read(dag), worldRootPages)
}

/**
 * The world's HLOD of the cache `metadata` describes at `base`, its DAG read when published, or
 * `undefined` for a cache that publishes none (a scene with no placed DAG, or one cooked without
 * it). Its table, its DAG and its bundles are read through `queue`, bound to it: a session's load
 * reads through the session's, a world's model through one of its own over its world's page cache.
 */
export async function openWorldRoots(
  metadata: ClusterManifest,
  base: string,
  queue: PageQueue,
  { signal }: { signal?: AbortSignal } = {},
) {
  const files = (metadata as { files?: Record<string, Announced | undefined> }).files ?? {}
  const tableFile = announcedFile(files, WORLD_ROOTS_FILE, base)
  const dagFile = announcedFile(files, WORLD_ROOTS_DAG, base)
  if (!tableFile) return undefined
  const tableBytes = await readWhole(queue, tableFile, signal ?? queue.signal)
  if (hasHeads(tableBytes))
    return openOnIndex(
      await openIndexedWorld(tableBytes, base, queue, signal ?? queue.signal),
      base,
      queue,
      signal,
    )
  const table = readWorldRoots(tableBytes)
  let read = tableBytes.byteLength
  const url = new URL(table.payload.url, base).href
  const bundles = createWorldBundles(table, url)
  // Bound first: the queue's catalogue takes every bundle and page once.
  bundles.bind(queue)
  const dag =
    dagFile &&
    (await openDag(table, url, dagFile, async (page) => {
      const bytes = await bundles.file(page, signal)
      read += bytes.byteLength
      return bytes
    }))
  return worldRootsHold(
    [table, base],
    bundles,
    dag,
    dag ? dagFile.bytes : 0,
    pouredInTable(table),
    () => ({ standing: read, read }),
  )
}

/** The world `opened` on its index, read from the cache at `base`: the heads of the actors nothing
 *  coarser stands for read now through `queue` — the first image draws them, whatever it sees —,
 *  every other as its cell is held. */
async function openOnIndex(
  opened: Awaited<ReturnType<typeof openIndexedWorld>>,
  base: string,
  queue: PageQueue,
  signal?: AbortSignal,
) {
  const { table, url, entries, heads, read } = opened,
    bundles = createWorldBundles(table, url, heads)
  bundles.bind(queue)
  const { worldRootPages } = await families.worldStream.load(),
    dag = indexedWorldDag(opened, heads, worldRootPages)
  await bundles.keepHeads(
    entries.filter(({ parent, clusters }) => parent < 0 && clusters > 0).map(({ cell }) => cell),
    signal,
  )
  let named = 0
  const poured = pouredInSection(opened, async (page) => {
    const bytes = await bundles.file(page)
    named += bytes.byteLength
    return bytes
  })
  return worldRootsHold([table, base], bundles, dag, 0, poured, () => ({
    standing: read + named + heads.recordBytes.standing,
    read: read + named + heads.recordBytes.read,
  }))
}

/** What the session asks of `bundles`: the cells' holds, and what each holds. */
const holdsOf = (bundles: ReturnType<typeof createWorldBundles>) => ({
  /** What the session does with the records of a cell's head before the cell holds its actor
   *  (`HeadArrival`), and what a session keeps of it past the last hold; never of a world read whole. */
  takeHeads: bundles.takeHeads,
  wantsHead: bundles.wantsHead,
  keepHead: bundles.keepHead,
  /** HLOD cell `cell` holds its actor's roots (`worldBundles.ts`). */
  hold: bundles.hold,
  /** `cell` let go: a bundle no held cell needs any more is let go. */
  release: bundles.release,
  /** The bytes of a bundle — an actor's rows (`WorldRoots.rows`) — read as its cell holds it. */
  bytesOf: bundles.bytesOf,
  /** The most urgent priority a hold asked a bundle at (`worldBundles.ts`). */
  priorityOf: bundles.priorityOf,
  /** The bundles the cells hold now, ascending. */
  held: bundles.held,
  /** Tells a watcher each bundle the cells start or stop holding (`worldBundles.ts`). */
  watch: bundles.watch,
  /** The cells that hold their actor now, and each that starts or stops (`worldSeats.ts`). */
  cells: bundles.cells,
  holdsCell: bundles.holdsCell,
  watchCells: bundles.watchCells,
  /** The session's queue the bundles are read through, bound by each session. */
  bind: bundles.bind,
})

/** The hold of `table`, read from the cache at `base`, over its `bundles` and its DAG `dag`, of `dagBytes`, `pouredBy` the cells
 *  its world actors poured, `graph` the bytes of its records now. */
function worldRootsHold(
  [table, base]: readonly [WorldRoots, string],
  bundles: ReturnType<typeof createWorldBundles>,
  dag: WorldDag | undefined,
  dagBytes: number,
  pouredBy: PouredBy,
  graph: () => { standing: number; read: number },
) {
  let posed: { readonly rows: PlacementRows } | undefined,
    worn: readonly PageSurface[] = []
  return {
    table,
    /** The folder of its cache: whose cells light the scene while it is drawn (`meshFiles.ts`). */
    base,
    /** The actors the cut packs and draws — none for actors all rows — and the chain of cells whose
     *  switch it follows (`worldRootDag`); `undefined` for a chain of no cell. */
    dag,
    /** Each actor's flattened material, by the rank its clusters name: the scene's surfaces of
     *  the tables' `hlodMaterials` (`wear`), none before the scene that opened it is built. */
    get surfaces() {
      return worn
    },
    /** The actors wear `surfaces`, built from the scene tables with the scene's own materials. */
    wear(surfaces: readonly PageSurface[]) {
      worn = surfaces
    },
    /** The rows that pose the actors: one per placement of their model, each its world — the
     *  rows the poses hold now, grown with the model's sources. Absent, the actors stand at the
     *  scene's origin, as a scene opened alone does. */
    get pose() {
      return posed?.rows
    },
    /** The session draws the table as `draw` says: the model that holds it is placed in the world
     *  (`pose`, a row per placement). */
    drawnAs(draw: { pose?: { readonly rows: PlacementRows } }) {
      posed = draw.pose
    },
    /** The HLOD 0 cells that hold what a world actor poured (`worldPoured.ts`). */
    pouredBy,
    ...holdsOf(bundles),
    /** What the session reserves off the page cache's total for it: the DAG — the bundles held
     *  are the cache's own entries, never counted twice. */
    reserved: () => dagBytes,
    /** The bytes of its records, as the cache writes them: those its actors stand for, and those read
     *  so far. Of a world read whole, every record has its actor, the DAG's own bytes let go once cut
     *  (`cutWorldRoots`); of one opened on its index, a head's stand while it is in. */
    get graph() {
      return graph()
    },
  }
}

export type WorldRootsHold = NonNullable<Awaited<ReturnType<typeof openWorldRoots>>>
