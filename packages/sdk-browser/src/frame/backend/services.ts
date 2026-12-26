import type { PageRec } from '../../geometry/selection/types.ts'
import {
  createWebgpuResidencySets,
  type WebgpuResidencySets,
} from '../../geometry/residency/sets.ts'
import { createGroupClosure } from '../../geometry/cut/groupClosure.ts'
import { createImageRelevance } from '../../geometry/residency/imageRelevance.ts'
import { pressureSlots } from '../../geometry/residency/poolPressure.ts'
import { createWebgpuCutPublication } from '../../geometry/cut/adoption/publication.ts'
import { createPageSource } from './readPage.ts'
import { awaitsPageBytes, pageAddress } from '../../geometry/rows/page/pageSlots.ts'
import type { WebgpuPagesCore } from './runtime.ts'
import { createBootstrapFor, createClusterSyncFor, createResidencyFor } from './serviceParts.ts'
import { coverHeldRoots } from '../prepare/heldCover.ts'
import { followHeldCells } from '../prepare/worldSeats.ts'
import { arenaInts } from '../../wasm/arenaInts.ts'
import { holdRanks } from '../../placement/ranks/rankMap.ts'
import {
  imprintRequestCuts,
  forgetImprintRequests,
} from '../../lighting/surfaceAtlas/capture/imprintRequests.ts'
import {
  forgetPagedShadowRequests,
  pagedShadowMapRequestCuts,
} from '../../lighting/shadows/pagedShadow/traversal/requests.ts'

export type WebgpuPagesServices = ReturnType<typeof createWebgpuPagesServices>

/** The residency sets of `rt`'s pages: an image that moves no page touches them not. */
function residencySetsOf(rt: WebgpuPagesCore) {
  const { tracking, bootstrapKey } = rt.setup
  return createWebgpuResidencySets({
    tracking,
    bootstrapKey,
    packedPages: rt.layout.packedPages,
    packedOf: rt.layout.clusters.pageIndexOf,
    lists: arenaInts,
  })
}

/** Whether an arrival can change the image, over the requests of `residencySets`; the held frame
 *  survives one that cannot. */
function imageRelevanceOf(rt: WebgpuPagesCore, residencySets: WebgpuResidencySets) {
  const { tracking, bootstrapKey } = rt.setup
  return createImageRelevance({
    tracking,
    bootstrapKey,
    requests: residencySets.requests,
    pinned: (key) => !!rt.gpu.cache?.isPinned(tracking.pageCatalog[key]),
  })
}

/** The readbacks the streaming reads its requests from: every view's last adopted, the shadow
 *  views' and the imprints' requests behind them. */
const streamedReadbacks = (
  rt: WebgpuPagesCore,
  publication: Pick<ReturnType<typeof createWebgpuCutPublication>, 'viewReadbacks'>,
) => imprintRequestCuts(rt.run, pagedShadowMapRequestCuts(rt, publication.viewReadbacks()))

/** What the services hold by rank follows every compaction of the session's ranks: the residency
 *  sets, held after the publication — the pages of the roots let go leave the sets before the
 *  wanted list is renumbered —; the shadow views' and the imprints' requests, landed or on their way,
 *  which name the ranks before, let go as the views' readbacks are (`streamedReadbacks`). */
function holdServiceRanks(rt: WebgpuPagesCore, residencySets: WebgpuResidencySets) {
  holdRanks(rt.layout, 'residencySets', ({ packed }) => residencySets.renumber(packed))
  holdRanks(rt.layout, 'descentRequests', () => {
    forgetPagedShadowRequests(rt)
    forgetImprintRequests(rt.run)
  })
}

/** The residency machinery: the clusters' sync, the bootstrap cover, the pin updater, the
 *  streaming of the geometry pool and the GPU cut adopter. Each reads the runtime lazily, so none
 *  holds a stale frame. */
export function createWebgpuPagesServices(rt: WebgpuPagesCore) {
  const { gpu } = rt,
    { packedPages, placement } = rt.layout,
    { sourceBytes } = rt.setup
  /** The groups a cut's pages close over: what the cache must hold for the cut rule to draw them. */
  const closure = createGroupClosure(rt.layout.selectionRoots, placement, packedPages)
  const pageSource = createPageSource(rt)
  // A cluster drawn from its quantized page needs no index page: its slot is filled from the page
  // reader above. Only a cluster that still draws from an index buffer waits for one.
  const hasBytes = (rec: PageRec) => !awaitsPageBytes(rec) || sourceBytes.has(pageAddress(rec))
  /** True while the pool holds the slot this cluster draws from, at its own address. */
  const poolHolds = (rec: PageRec) => !!gpu.cache?.get(pageAddress(rec))
  const residencySets = residencySetsOf(rt)
  /** The streaming slots the pool's pressure reads the requests against (`pressureSlots`). */
  const streamingSlots = () => pressureSlots(rt.setup.geometryPool, residencySets.coverSlots)
  const affectsImage = imageRelevanceOf(rt, residencySets)
  const residency = createResidencyFor(rt, { residencySets, hasBytes, streamingSlots })
  // The clusters' pass reads each page given up for good where the streaming holds it.
  const clusterSync = createClusterSyncFor(rt, residency)
  // The roots the world's held cells add to the cover — those of a bundle refused for good given
  // up —, followed for the backend's life.
  coverHeldRoots(rt, residencySets, residency)
  followHeldCells(rt)
  const bootstrapState = createBootstrapFor(rt, hasBytes, residencySets, residency)
  const publication = createWebgpuCutPublication(rt, residencySets, closure)
  holdServiceRanks(rt, residencySets)
  return {
    /** The clusters' records brought level with the pool's pages (`../../geometry/cluster/clusterResidency.ts`);
     *  whether it did anything. */
    syncClusters: clusterSync.sync,
    /** Whether the pass is owed: the cache moved a page, or the surfaces did. */
    clustersOwed: () => clusterSync.owed,
    /** Whether the cut under way lacks a page the pool holds; a surface alone never says so. */
    clustersMissing: () => clusterSync.missing,
    /** Whether a row that arrived is still dithered in (`../../visibility/arrival.ts`). */
    clustersArriving: () => clusterSync.arriving,
    /** The frame's streaming update over the views' readbacks (`../../geometry/residency/queue.ts`),
     *  the shadow views' and the imprints' requests among them. */
    queueCutResidency: () => residency.queueCuts(streamedReadbacks(rt, publication)),
    pageSource,
    hasBytes,
    poolHolds,
    residencySets,
    bootstrapState,
    residency,
    affectsImage,
    ...publication,
    // The publication's tables (the residency sets and the pages streamed among them), the
    // streaming's requests, then the clusters'.
    hostTableBytes: () => publication.hostTableBytes() + residency.hostBytes + clusterSync.bytes,
  }
}
