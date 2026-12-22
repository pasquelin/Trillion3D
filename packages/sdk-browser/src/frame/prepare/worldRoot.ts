/**
 * THE WORLD'S HLOD IN THE WEBGPU CUT: each HLOD cell drawn by its placements or an HLOD actor,
 * through the one cut.
 *
 * The world the scene's manifest opened (`EngineContext.worldRoots`) and the stream it read at load
 * (`drawn`) give the cut its last roots, one per HLOD actor and placement of its model
 * (`../../geometry/hlod/worldRecords.ts`), worn in the actors' flattened materials: their shared pages
 * join the catalogue — requested, held by
 * the pool and drawn as any page —, its geometry pages read as any geometry page
 * (`../../geometry/hlod/worldRuns.ts`), and each placed row links to the HLOD 0 cell it lies in
 * (`cellOfRoot`), whose one representation the cut follows (`../../geometry/dag/worlds/worldLinks.ts`). A
 * world whose packing would pass the pages the cut's per-page state tells apart (`SPARSE_IDS`) is
 * not packed: the scene keeps its GPU cut, its cells drawn by their placements alone. The roots
 * each HLOD cell holds join the cover the cut's cache keeps resident while it holds them
 * (`coverHeldRoots`).
 */
import type { EngineContext } from '../../session/engine/types.ts'
import type { PageRec, ClusterRoot } from '../../geometry/selection/types.ts'
import { indexPageRequests } from '../../geometry/selection/requests.ts'
import { worldSelectionRoots, type WorldHeld } from '../../geometry/hlod/worldRecords.ts'
import type { WorldRootsHold } from '../../geometry/hlod/worldRoots.ts'
import type { BundleMove } from '../../geometry/hlod/worldBundles.ts'
import { SPARSE_IDS } from '../../geometry/cut/sparseInts.ts'
import {
  filedCell,
  placementCell,
  rowCell,
  rowDrawnAs,
  type RowCell,
} from '../../geometry/partition/rowCells.ts'
import type { CellLink } from '../../geometry/dag/worlds/worldCells.ts'
import { isWorldRoot, type WorldChain } from '../../geometry/dag/worlds/worldLinks.ts'
import type { GpuSelection } from '../../gpu/core/selection.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import type { WebgpuPagesCore } from '../backend/runtime.ts'
import type { WebgpuResidencySets } from '../../geometry/residency/sets.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'

type Collected = {
  roots: ClusterRoot<PageRec>[]
  allPages: PageRec[]
  requests: Map<string, number>
}

/** The pages of `items`, roots or actors. */
const pagesIn = (items: readonly { readonly pages: readonly unknown[] }[]) =>
  items.reduce((sum, { pages }) => sum + pages.length, 0)

/** Whether the pages of `dag`'s actors, once per placement of its model (`instances`), and the pages
 *  every root places stay within the ids the cut keys its per-page state by (`SPARSE_IDS`):
 *  packed, each is one id. */
export const worldFits = (
  dag: { readonly actors: readonly { readonly pages: readonly unknown[] }[] },
  roots: readonly ClusterRoot<PageRec>[],
  instances = 1,
) => pagesIn(roots) + instances * pagesIn(dag.actors) <= SPARSE_IDS

/** How many instances of its chain the world `hold` draws takes, and roots each of its actors: one
 *  per row of its pose, one without. */
export const worldInstances = (hold: WorldRootsHold) => hold.pose?.capacity ?? 1

/** The chain of the world `context` draws, as a cut over `roots` follows it: none where its actors'
 *  roots are not among them — a world refused, or whose actors wear no surface. One of no actor
 *  with a page, its actors all rows, brings no root and is followed all the same. */
export function worldChain(
  { worldRoots: hold }: Pick<EngineContext, 'worldRoots'>,
  roots: readonly object[],
): WorldChain | undefined {
  const dag = hold?.dag
  if (!hold || !dag || (dag.actors.length && !roots.some(isWorldRoot))) return undefined
  return { ...dag.chain, instances: worldInstances(hold) }
}

/** Whether the session's world is one of rows alone whose instances `cut` does not all follow: it
 *  joined, or gained a placement, since the cut was packed. No root that joins tells it, and the
 *  chain's words are the packing's: another cut is made (`startGrownCut`). */
export function lacksWorldRows(
  { worldRoots: hold }: Pick<EngineContext, 'worldRoots'>,
  cut: GpuSelection | undefined,
) {
  if (!hold?.dag || hold.dag.actors.length) return false
  return (cut?.cellStates?.instances ?? 0) < worldInstances(hold)
}

/**
 * The cut's roots of the world `hold` draws, one per actor and placement of its model: their pages
 * worn in the actors' flattened materials (`WorldRootsHold.surfaces`), drawn after every root of
 * `roots`, each at its placement's pose; none when no actor has a surface.
 */
export function worldDagRoots(hold: WorldRootsHold, roots: readonly ClusterRoot<PageRec>[]) {
  const order = roots.reduce((most, root) => Math.max(most, root.pages[0]?.renderOrder ?? 0), 0)
  return worldSelectionRoots(hold.dag!, hold.surfaces, order + 1, hold.pose)
}

/** The pages of the actors' roots `placed`, once each: an actor's placements share theirs. */
export const actorPages = (placed: readonly ClusterRoot<PageRec>[]) =>
  [...new Set(placed.map((root) => root.pages))].flat()

/**
 * `collected`, the host scene's roots and pages, with the actors' roots last — one per actor and
 * placement of its model — and their pages, once, after every other, the request ranks indexed
 * again; as it was without an actor to draw.
 */
export function withWorldRoot<T extends Collected>(collected: T, context: EngineContext): T {
  const hold = context.worldRoots,
    dag = hold?.dag
  if (!hold || !dag) return collected
  const { roots, allPages } = collected
  if (!worldFits(dag, roots, worldInstances(hold))) return collected
  const placed = worldDagRoots(hold, roots)
  if (!placed.length) return collected
  appendAll(roots, placed)
  appendAll(allPages, actorPages(placed))
  return { ...collected, requests: indexPageRequests(allPages) }
}

/** No cell: `cellOfRoot`'s answer for a root no partition cell placed. */
const NO_CELL: CellLink = [-1, 0, -1, false, false]
/** The link `linkOf` fills and gives for a row in a cell: every caller consumes it before it asks
 *  for another. */
const link: CellLink = [-1, 0, -1, false, false]

/**
 * Where row `at` lies (`CellLink`, `../../geometry/partition/rowCells.ts`): its HLOD 0 cell, -1
 * for none — a node no cell placed (a core node, always loaded) —, the instance of the chain
 * it lies in — the placement of its model whose cell placed it —, its cell file, and whether that
 * file's main cell is wished: drawn as the source mesh, not as its HLOD 0 actor; or the HLOD cell
 * whose instanced actor it is a row of (`RowCell.actor`).
 */
const linkOf = (at: RowCell | undefined): CellLink => {
  if (!at) return NO_CELL
  link[0] = at.hlod
  link[1] = at.instance ?? 0
  link[2] = at.cell
  link[3] = !at.proxy
  link[4] = at.actor !== undefined
  return link
}

/** Where root `root`'s row lies (`linkOf`): in none for a parked row or a page-less root. */
function cellOfRoot(root: ClusterRoot<PageRec>): CellLink {
  const placement = root.placement
  if (!placement || root.parked || !root.pages[0]) return NO_CELL
  return linkOf(placementCell(placement))
}

/** Each placement of `roots` the new `cut` packs lies in the HLOD 0 cell and the cell file its row
 *  lies in now, as a row moved later tells it (`linkWorldCell`): a cut made at open, or for a
 *  growth. Nothing for a cut that follows no chain. */
export function linkWorldCells(cut: GpuSelection, roots: readonly ClusterRoot<PageRec>[]) {
  if (!cut.world) return
  for (let rank = 0; rank < roots.length; rank++) cut.placeInCell(rank, ...cellOfRoot(roots[rank]))
}

/** Row `index` of `rows`, whose root is `rank` (-1 for none yet), told to `rt`'s cut: a row whose
 *  root a growth will bring counts in its HLOD 0 cell — a row of an instanced actor in that actor
 *  — and its cell file as a placement not resident until then; one the blend pass draws never
 *  gets a root, and waits for none. Nothing when the cut follows no chain. */
export function waitWorldRow(
  rt: { run: { gpuSelection?: GpuSelection } },
  rows: PlacementRows,
  index: number,
  rank: number,
) {
  const cut = rt.run.gpuSelection
  if (!cut?.world) return
  const [cell, instance = 0, file, , actor] = linkOf(
    rank < 0 && !rows.blended ? rowCell(rows, index) : undefined,
  )
  cut.waitRow(rows, index, cell, instance, file, actor)
}

/** What a placement's record says of where its row lies `at`, one number: the HLOD level it draws
 *  as (`rowDrawnAs`) and, in its low bit, whether a world's switch draws it (`filedCell`). */
const writtenKey = (at: RowCell | undefined) => (rowDrawnAs(at) + 1) * 2 + (filedCell(at) ? 1 : 0)

/** What each placement root's record said of its row when it was last made (`writtenKey`): set by
 *  the making alone (`rowWrittenAs`). */
const writtenBefore = new WeakMap<object, number>()

/** The HLOD level placement root `rank` of `roots` draws as (`rowDrawnAs`), read as its record is
 *  made, and kept with whether a switch draws it: what `linkWorldCell` compares a move with. It
 *  names the clusters' diagnostic word alone (`diagnosticDrawnAs`), never what draws. */
export function rowWrittenAs(roots: readonly ClusterRoot<PageRec>[], rank: number) {
  const root = roots[rank],
    at = placementCell(root?.placement)
  if (root) writtenBefore.set(root, writtenKey(at))
  return rowDrawnAs(at)
}

/** Whether placement root `rank` of `roots` draws by a world's switch: its row lies in a cell file
 *  or is a row of an HLOD cell's actor (`filedCell`, `PLACEMENT_WORLD_SWITCHED`). */
export const rowSwitched = (roots: readonly ClusterRoot<PageRec>[], rank: number) =>
  filedCell(placementCell(roots[rank]?.placement)) !== undefined

/** Placement `rank` of `rt`'s cut lies where its row lies now (`cellOfRoot`): told where its row's
 *  cell moved (`takeCellsMoved`) or the row was parked or taken (`flipWorld`); nothing when it
 *  follows no chain. A placement that turned to draw as another HLOD level — its cell's HLOD 0
 *  actor or back to its source mesh (`RowCell.proxy`) —, or into or out of a world's switch, has its
 *  record made again: the decode of its clusters names what draws in their diagnostic word
 *  (`diagnosticDrawnAs`), and dithers none a switch draws as it arrives (`PLACEMENT_WORLD_SWITCHED`). */
export function linkWorldCell(
  rt: {
    layout: {
      selectionRoots: ClusterRoot<PageRec>[]
      clusters?: Pick<WebgpuPagesCore['layout']['clusters'], 'placementInfo'>
    }
    run: { gpuSelection?: GpuSelection }
  },
  rank: number,
) {
  const cut = rt.run.gpuSelection,
    root = rt.layout.selectionRoots[rank]
  if (!root) return
  if (cut?.world) cut.placeInCell(rank, ...cellOfRoot(root))
  const placement = root.placement,
    clusters = rt.layout.clusters
  if (!clusters || !placement) return
  // Against what its record was made with: made again until it says it.
  if ((writtenBefore.get(root) ?? writtenKey(undefined)) === writtenKey(placementCell(placement)))
    return
  clusters.placementInfo.mark(rank)
}

/** The pages each bundle of the world's table holds for its cells, over the actors `roots` places. */
function heldPages(roots: readonly ClusterRoot<PageRec>[]) {
  const pagesOf = new Map<number, PageRec[]>(),
    actors = new Set<WorldHeld['held']>()
  // The placements of one actor share the map of the pages its cell holds.
  for (const root of roots) if (isWorldRoot(root)) actors.add((root as unknown as WorldHeld).held)
  for (const held of actors)
    for (const [bundle, pages] of held)
      appendAll(
        entryOf(pagesOf, bundle, () => []),
        pages,
      )
  return pagesOf
}

/**
 * Follows on `sets` the holders the world's held HLOD cells add to the root cover
 * (`../../geometry/residency/coverHolders.ts`): each HLOD cell's actor's roots (`pack.rs`) in each bundle
 * the cells start or stop holding (`../../geometry/hlod/worldBundles.ts`), as the packed actors name
 * them. Each move wakes the next image, which loads them. A cell let go takes its roots out with
 * it. A bundle whose read was refused for good takes them out too, and gives them up (`residency`,
 * `refuse`): they never come, so the readable roots of their cell's actor draw without them; a
 * cell holding that bundle anew takes them back, and its read is asked again. The backend gone, the
 * cover lets go of them all.
 * Nothing without a packed actor.
 */
export function coverHeldRoots(
  rt: Pick<WebgpuPagesCore, 'context' | 'layout' | 'signal' | 'run'>,
  sets: Pick<WebgpuResidencySets, 'holdCover'>,
  residency: { refuse(pages: readonly PageRec[], value: boolean): void },
) {
  const world = rt.context.worldRoots,
    pagesOf = heldPages(rt.layout.selectionRoots)
  if (!world || !pagesOf.size) return
  const cover = (bundle: number, move: BundleMove) => {
    const pages = pagesOf.get(bundle)
    if (!pages) return
    if (move !== 'released') residency.refuse(pages, move === 'failed')
    sets.holdCover(pages, move === 'held')
    rt.run.gate.resourcesChanged(CAUSE.worldCover)
  }
  const unwatch = world.watch(cover)
  const end = () => {
    unwatch()
    for (const bundle of world.held()) cover(bundle, 'released')
  }
  rt.signal.addEventListener('abort', end, { once: true })
}
