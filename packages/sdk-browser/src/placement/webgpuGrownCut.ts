/**
 * A GROWTH IN PLACE JOINS, between two images (`growth/webgpuGrowth.ts`): the roots the cut made over
 * them let go for good leave the session's ranks (`ranks/compactSession.ts`), the waiting roots join
 * every list the session reads by rank — the cut's roots, the packed catalogue, the per-page cluster
 * arrays, the placement worlds and records, the temporal pass's previous poses, the shadow mobility,
 * the root boxes —, the cut made over them replaces the running one — or the running one took them
 * in place —, a generation a class move brought replaces the one its rows drew
 * (`append/classMoveSettle.ts`), and the new placement rows follow their owner's writes.
 */
import { markFields } from '../lighting/fieldMarks.ts'
import { blendedPageCountOf } from '../frame/prepare/layout.ts'
import { appendPackedBases } from '../geometry/selection/placements.ts'
import type { GpuSelection } from '../gpu/core/selection.ts'
import type { ClusterRoot, PageRec } from '../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { joinRowRoots } from './update.ts'
import { adoptRootedReaders } from './compose/gpuCompose.ts'
import { updateWebgpuPlacements } from './webgpuPlacements.ts'
import { adoptCut, layOutWorlds } from '../frame/prepare/cut.ts'
import { coverHeldRoots } from '../frame/prepare/heldCover.ts'
import { followHeldCells } from '../frame/prepare/worldSeats.ts'
import { settleLateActors } from '../frame/prepare/lateActors.ts'
import { takeGrownCopies, type GrowthInFlight } from './growth/webgpuGrowth.ts'
import { heldBy, startGrownCut } from './growth/grownCutStart.ts'
import { letAdoptedGo } from './growth/leavingRoots.ts'
import { compactSession } from './ranks/compactSession.ts'
import type { Renumbering } from './ranks/rankMap.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import { shut } from './growth/growthOf.ts'
import { growBlend, waitsForFrontDepth, waitsForRefraction } from '../blend/growth.ts'
import { announceGrowth } from './growth/growthAnnounce.ts'
import { joinDeformation, placeDeformation } from '../modules/deformation/engine.ts'
import { followPlacementMobility } from '../frame/render/followMobility.ts'
import { replayRewrites } from '../frame/render/movedGeometry.ts'
import { landedClassMoves, settleClassMoves } from './append/classMoveSettle.ts'
import { askLanded } from './append/classMoves.ts'
import { rootBoxesLanded } from './roots/rootPasses.ts'

/**
 * The roots that joined since the last image join the cut, between two images: a cut made beside
 * that landed replaces the running one, and the roots the growths since brought take a cut's room
 * and join it (`startGrownCut`). What an image's entry does first, and what a world's change list
 * does before it hands a mesh over to a row that joined (`PlacementGrowth.joinLanded`): the image
 * that follows draws it, as the GPU scene's update adds and removes primitives together before the
 * frame that draws them.
 */
export function joinLandedRoots(rt: WebgpuPagesRuntime) {
  if (shut(rt)) return
  // The tables the cut's growth made beside the ones it cuts on go in place first, between two
  // images, before roots join their room and anything is encoded against them: no image waits for
  // them, and a hand-over finds the room they hold (`commitGrownTables`). A view at rest is drawn
  // again on them: its image may lack what the list in place had no room for (#1745).
  if (rt.run.gpuSelection?.commitGrownTables()) rt.run.gate.resourcesChanged(CAUSE.cutAdopted)
  adoptGrownCut(rt)
  if (startGrownCut(rt)) adoptGrownCut(rt)
  settleLateActors(rt)
}

/** Whether the cut `growth` holds ready can be adopted now: it holds the session's roots it keeps
 *  (`heldBy`) and those waiting — the ranks its compaction gives those of the session —, what a
 *  copy among them joins over is made, and the kernel that derives the roots' boxes and stretches
 *  before its every run landed (`rootBoxesLanded`): a session's first roots, taken after its first
 *  image before it did, join once it landed, the image drawn without them and no frame held. */
function adoptable(rt: WebgpuPagesRuntime, growth: GrowthInFlight) {
  const ready = growth.ready
  if (!ready || heldBy(rt, ready) + growth.roots.length !== ready.roots) return false
  // A refracting copy joins over the distortion's targets, asked of the frame; a blend over the
  // front depth the targets and the Hi-Z were remade to hold.
  if (waitsForRefraction(rt, growth.copies) || waitsForFrontDepth(rt, growth.copies)) return false
  const device = rt.gpu.device
  return !device || rootBoxesLanded(rt, device)
}

/**
 * @internal At frame entry, a cut made over every root replaces the running one (step 3): the roots
 * it let go for good leave the session's ranks first (`compactSession`), the waiting roots join
 * every list read by rank behind those that stay, the new cut takes the pool's residency, and the
 * new rows follow their owner's writes. False when no growth is ready.
 */
export function adoptGrownCut(rt: WebgpuPagesRuntime) {
  const growth = rt.growth,
    ready = growth?.ready
  if (!growth || !ready || !adoptable(rt, growth)) return false
  growth.ready = undefined
  // The cut that took them in place is no longer the session's: they are asked again.
  if (ready.inPlace && ready.cut !== rt.run.gpuSelection) {
    growth.appended = 0
    growth.asked = true
    return false
  }
  // Before any root joins, while the roots the running cut took in place are still counted: those
  // that join take their ranks behind the roots that stay.
  if (ready.map) compactSession(rt, ready.map)
  growth.appended = 0
  const { selectionRoots, packedPages } = rt.layout
  const added = growth.roots.splice(0),
    first = packedPages.length,
    firstRank = selectionRoots.length
  // A class move's generation among them replaces the one its rows draw, read before they join.
  const landed = landedClassMoves(rt, added)
  joinAdded(rt, added, first, firstRank, ready.cut)
  // Taken in place, the running cut already holds them; else the cut made over them replaces it,
  // the poses it keeps of the running one each at its new rank.
  const followed = !!rt.run.gpuSelection?.world
  if (!ready.inPlace) swapCut(rt, ready.cut, ready.map?.roots)
  // A world that joined with them is the session's (`append/webgpuAppendWorld.ts`): the roots its held
  // cells add follow the cells, as at the open.
  if (!followed && ready.cut.world) {
    coverHeldRoots(rt, rt.services.residencySets, rt.services.residency)
    followHeldCells(rt)
  }
  // The generations they replace leave in this very step, before any row follows again.
  if (landed) settleClassMoves(rt, landed, added, firstRank)
  // The new rows as their owner wrote them meanwhile: parked or taken, posed, casting or not.
  for (const root of added)
    if (root.placement)
      updateWebgpuPlacements(rt, root.placement.rows, root.placement.index, root.placement.index)
  // And the vertices they draw as the host rewrote them meanwhile: bounded where they lie now.
  replayRewrites(rt, added)
  letAdoptedGo(rt)
  announceGrowth(rt, added, firstRank)
  // A source a material write reached while it joined moves now where the last write asks it.
  askLanded(rt)
  return true
}

/** `added` join every list the session reads by rank, behind rank `firstRank` and packed page
 *  `first`: the roots, the packed catalogue and its cluster arrays, the deformation's records, the
 *  transparent pass, the placements' records, the worlds — laid out for every placement the tables of
 *  `cut`, which holds them, do —, and the shadow mobility. */
function joinAdded(
  rt: WebgpuPagesRuntime,
  added: readonly ClusterRoot<PageRec>[],
  first: number,
  firstRank: number,
  cut: GpuSelection,
) {
  const { layout } = rt
  joinRoots(rt, added)
  layout.blendedPageCount += blendedPageCountOf(added)
  layout.clusters.addPages(first, added, {
    seated: (i) => cut.seats?.seated(firstRank + i) ?? true,
    refused: rt.services.residency.refused,
  })
  // Their records join the deformation's, before the blended items name them; the pool lays its
  // tail out for them once these exist, and the placements' records are made for them.
  const copies = takeGrownCopies(rt)
  joinDeformation(rt, added, firstRank)
  // The blended copies join the pass with the ranks their pages hold now, before the first sync of
  // the rows names them.
  joinBlend(rt, copies, added, first)
  // A row a parent composed for its readers while its root waited is the roots pass's now.
  adoptRootedReaders(rt)
  placeDeformation(rt)
  layout.clusters.placementInfo.joined(layout.selectionRoots.length)
  // The worlds the cut takes, laid out for every placement its tables hold: a growth into its room
  // keeps them, one past it lays them out once more.
  layOutWorlds(layout, Math.max(1, layout.selectionRoots.length, cut.worldCapacity))
  followPlacementMobility(rt)
}

/** `added` join the roots behind the others: the placement tables grow in place for them
 *  — the new clusters read their primitive's own shared records (#1235), and the pool's copies
 *  follow the instances (`clusters.addPages`) —, and the retained ranks read their packed pages. */
function joinRoots(rt: WebgpuPagesRuntime, added: readonly ClusterRoot<PageRec>[]) {
  const { layout, setup } = rt,
    from = layout.selectionRoots.length
  for (const root of added) {
    layout.selectionRoots.push(root)
    setup.roots.push(root)
  }
  joinRowRoots(layout.selectionRoots, from)
  appendPackedBases(layout.selectionRoots, from, layout.placement) // in place: readers hold this object
  // The meshes' fields may have landed or left since their pages were collected.
  markFields(rt.context, added)
  setup.hostRanks.layOut()
}

/** The blended `copies` join the transparent pass; one the device refuses is said once. */
function joinBlend(
  rt: WebgpuPagesRuntime,
  copies: ReturnType<typeof takeGrownCopies>,
  roots: readonly ClusterRoot<PageRec>[],
  base: number,
) {
  if (!copies.length) return
  try {
    growBlend(rt, rt.gpu.device!, copies, roots, base)
  } catch (error) {
    rt.diag.diagnosticFailure('blend-growth-failed', error)
  }
}

/** `cut` replaces the running cut, its words, worlds, poses and residency made from the rows
 *  (`adoptCut`); `ranks`, those the compaction its adoption made gave the running cut's
 *  (`compactSession`), what it takes of that cut following. The views drawn aside cut on it anew. */
function swapCut(rt: WebgpuPagesRuntime, cut: GpuSelection, ranks?: Renumbering) {
  const { run } = rt
  adoptCut(rt, cut, ranks)
  // Every view's cut aside was on the old tables: each makes its own anew at its next image.
  for (const view of [rt.views.main, ...rt.views.persistent]) {
    const held = view === rt.views.active ? run : view.run
    held.asideCut?.dispose()
    held.asideCut = undefined
  }
}
