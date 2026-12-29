import type { PageRec } from '../../geometry/selection/types.ts'
import { updateTransparentSpan } from '../../blend/transparent/spans.ts'
import { createResidencyFollower } from '../../geometry/residency/residencyFollow.ts'
import { createClusterResidency } from '../../geometry/cluster/clusterResidency.ts'
import { createInfoWriter } from '../../geometry/cluster/infoWrite.ts'
import { stampsArrival } from '../render/arrivalDither.ts'
import { createClusterMeasure } from '../../geometry/dag/info/measure.ts'
import { placementSource } from '../render/placementTables.ts'
import type { WebgpuResidencySets } from '../../geometry/residency/sets.ts'
import { createWebgpuPinUpdater } from '../../geometry/residency/pinUpdater.ts'
import { createWebgpuBootstrap } from '../loop/bootstrap.ts'
import { leaveRootCover } from '../prepare/rootCover.ts'
import { createWebgpuResidencyQueue } from '../../geometry/residency/queue.ts'
import { createPageParents } from '../../geometry/selection/pageParents.ts'
import { createGroupClosure } from '../../geometry/cut/groupClosure.ts'
import { acceptPage, dropPage } from '../io/pageApi.ts'
import {
  geometryFailedAhead,
  pageAddress,
  readGeometryAhead,
} from '../../geometry/rows/page/pageSlots.ts'
import { markWebgpuLost } from '../io/lost.ts'
import type { WebgpuPagesCore } from './runtime.ts'
import type { CutSeats } from '../../geometry/dag/runtime/runtimeSeats.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** The residency follower of the clusters' table: a page whose words moved is flagged for the
 *  clusters' pass and its transparent span; one whose primitives changed, for the rays. */
function clusterFollower(rt: WebgpuPagesCore) {
  const { gpu } = rt,
    { clusters } = rt.layout
  return createResidencyFollower({
    table: clusters,
    getCache: () => gpu.cache,
    onOffsetChange(page, words) {
      clusters.touchPage(page)
      // A blended page draws from a span of each of its placements.
      if (rt.layout.recordOf(page)?.transparent)
        clusters.instances.placed(page, (packed) => updateTransparentSpan(rt, packed, words))
      rt.rays?.moved(page)
    },
  })
}

/** The clusters' residency: the residency follower, the writer of cluster records and the pass
 *  that brings them level with the pool (`../../geometry/cluster/clusterResidency.ts`), each page
 *  it names read given up for good or not as the streaming has it (`residency.refused`) — a ray's
 *  record reading it again once it moved. */
export function createClusterSyncFor(
  rt: WebgpuPagesCore,
  residency: Pick<ReturnType<typeof createWebgpuResidencyQueue>, 'refused'>,
) {
  const { run, gpu } = rt,
    { clusters, packedPages } = rt.layout
  const follower = clusterFollower(rt)
  // The placements' records are made from the session, bound now that it exists.
  clusters.placementInfo.bind(placementSource(rt))
  /** Where the records go: the cut's buffers, none before the cut exists. */
  const target = {
    device: undefined as unknown as GPUDevice,
    buffer: undefined as unknown as GPUBuffer,
    infoShift: undefined as unknown as Uint32Array,
    placement: rt.layout.placement,
    seats: undefined as CutSeats | undefined,
    /** The clusters never measured are listed for the GPU's measure of their longest edge. */
    measure(records: Uint32Array, count: number) {
      const measure = (rt.vis.clusterMeasure ??= createClusterMeasure(target.device))
      measure.ask()
      measure.queue(records, count)
    },
    wrote: (first: number, count: number) => run.gpuSelection!.infoWritten?.(first, count),
  }
  // Written where the cut reads them, when its pass flags the page: no cluster waits for a row.
  // Off the visibility state, read at each record: the atlases exist from the textures'
  // preparation on, and it hears there that an as-is surface was written (`asIsShown`).
  return createClusterResidency({
    clusters,
    packedPages,
    roots: rt.layout.selectionRoots,
    follower,
    cacheReady: () => !!gpu.cache,
    target() {
      const cut = run.gpuSelection
      if (!cut || !gpu.device) return undefined
      target.device = gpu.device
      target.buffer = cut.info
      target.infoShift = cut.infoShift
      target.seats = cut.seats
      return target
    },
    write: createInfoWriter(rt.vis),
    classes: rt.vis.presentClasses,
    drawnClasses: rt.vis.drawnClasses,
    imprintClasses: rt.vis.imprintClasses,
    displacedClasses: rt.vis.displacedClasses,
    casterClocks: rt.vis.casterClocks,
    // Origin of the resource change: the page enters residency or leaves it.
    onResidenceChange: () => run.gate.resourcesChanged(CAUSE.pageResidence),
    refused: residency.refused,
    onRefused: (page) => rt.rays?.moved(page),
    // A root that arrives after the first image is dithered in (`../../visibility/arrival.ts`).
    arrives: (rec) => stampsArrival(rt, rec),
    clock: () => run.graphClocks.realTime,
  })
}

/** `pages` given up for good, or taken back (`residency.refuse`): each packed rank of each named to
 *  the clusters' pass, which reads the refusal where it is true and flags it for the cut and the
 *  rays (`createClusterSyncFor`); the next image reads it. */
function refusalMoved(rt: WebgpuPagesCore, pages: readonly PageRec[]) {
  const { clusters } = rt.layout
  for (const page of pages) clusters.instances.eachPrimitive(pageAddress(page), clusters.touchPage)
  rt.run.gate.resourcesChanged(CAUSE.pageResidence)
}

/** The bootstrap cover: the pages read before the first cut. One it cannot read or load leaves the
 *  cover (`leaveRootCover`), is given up for good (`residency.refuse`) — never streamed again, and
 *  no root waits for it in the cut —, and its geometry is said by name (`onContentRefused`): the
 *  session draws the rest. One the pool found no place for stays in the cover, missing
 *  (`lackCover`). */
export function createBootstrapFor(
  rt: WebgpuPagesCore,
  hasBytes: (rec: PageRec) => boolean,
  sets: WebgpuResidencySets,
  residency: Pick<ReturnType<typeof createWebgpuResidencyQueue>, 'refuse'>,
) {
  const { run, gpu, diag, context } = rt
  return createWebgpuBootstrap({
    pages: rt.setup.bootstrap,
    // The pool the device granted, read when said: prepare grants it after the services exist.
    getSlots: () => rt.setup.slots,
    tracking: rt.setup.tracking,
    signal: rt.signal,
    readPage: context.readPage,
    acceptPage: (key, data) => acceptPage(rt, key, data),
    getCache: () => gpu.cache,
    getFrame: () => run.frame,
    isLost: () => run.lost,
    hasBytes,
    leaveOut(pages, cause) {
      leaveRootCover(rt.setup, sets, pages)
      residency.refuse(pages)
      const more = pages.length > 1 ? ` and ${pages.length - 1} more` : ''
      context.onContentRefused?.(`the geometry of root page ${pages[0].url}${more}`, `${cause}`)
    },
    // No place for them at open is no failure: they stay in the cover, loaded as room comes.
    lack: (pages) => sets.lackCover(pages),
    engineDiagnostic: diag.engineDiagnostic,
    traceDiagnostic: diag.traceDiagnostic,
    diagnosticFailure: diag.diagnosticFailure,
  })
}

/** How the geometry pages are read ahead of the pool, and which of them failed. */
function pageReaders(
  context: WebgpuPagesCore['context'],
  geometryUrls: WebgpuPagesCore['setup']['geometryUrls'],
) {
  const read = context.readGeometryPage
    ? readGeometryAhead(geometryUrls, context.readGeometryPage)
    : () => undefined
  const invalid = context.geometryPageFailed
    ? geometryFailedAhead(geometryUrls, context.geometryPageFailed)
    : () => false
  return { read, invalid }
}

/** The cover's missing pages in the order their holders' reads are asked: the bundle whose cell
 *  took its turn to load first, first (`../../geometry/hlod/hlodHolds.ts`); a page with no holder
 *  before them, one whose bundle no cell holds after, ties in the cover's own order. Only the order
 *  they start in: each page reads in the pages' own lane (`PRIORITY_VISIBLE`). */
const coverRankOf = (context: WebgpuPagesCore['context']) => (page: PageRec) =>
  page.holder === undefined
    ? 0
    : Math.min(context.worldRoots?.priorityOf(page.holder) ?? 0, Number.MAX_VALUE)

/** The streaming of the geometry pool: the root cover's pins, and the update each frame runs over
 *  the views' readbacks (`../../geometry/residency/queue.ts`). */
export function createResidencyFor(
  rt: WebgpuPagesCore,
  parts: {
    residencySets: WebgpuResidencySets
    hasBytes: (rec: PageRec) => boolean
    streamingSlots: () => number
  },
) {
  const { run, gpu, diag, context } = rt,
    { tracking, geometryUrls } = rt.setup,
    { clusters } = rt.layout,
    { residencySets } = parts
  const { selectionRoots, placement, packedPages } = rt.layout
  const rankOf = (rec: PageRec) => clusters.pageIndexOf(rec) ?? -1
  const parentsOf = createPageParents(selectionRoots, placement, rankOf)
  const pinUpdater = createWebgpuPinUpdater({
    tracking,
    sets: residencySets,
    bootstrapKey: rt.setup.bootstrapKey,
    deferredDrops: run.deferredDrops,
    traceEnabled: diag.traceEnabled,
    traceDiagnostic: diag.traceDiagnostic,
  })
  const { read, invalid } = pageReaders(context, geometryUrls)
  return createWebgpuResidencyQueue({
    tracking,
    sets: residencySets,
    // The requests' own counted closure: what every view, descent and prefetch asks, closed over
    // its groups (`../../geometry/residency/requestedUnits.ts`).
    closure: createGroupClosure(selectionRoots, placement, packedPages),
    owner: rt.layout,
    roots: selectionRoots,
    placement,
    rankOf,
    packedPages,
    settings: context,
    streamingSlots: parts.streamingSlots,
    getCache: () => gpu.cache,
    getFrame: () => run.frame,
    standing: context.worldImageClock === true,
    isLost: () => run.lost,
    updatePins: () => pinUpdater(gpu.cache, run.shown, run.frame, (key) => dropPage(rt, key, true)),
    parentsOf,
    hasBytes: parts.hasBytes,
    read,
    invalid,
    coverRank: coverRankOf(context),
    refusalMoved: (pages) => refusalMoved(rt, pages),
    signal: rt.signal,
    markLost: (error) => markWebgpuLost(rt, { reason: 'residency', message: String(error) }),
    traceEnabled: diag.traceEnabled,
    traceDiagnostic: diag.traceDiagnostic,
    diagnosticFailure: diag.diagnosticFailure,
  })
}
