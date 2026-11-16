import type { SurfaceAtlasFrameMetrics } from '../../../../sdk-core/src/contracts/surfaceAtlasMetrics.ts'
import {
  recaptureOwed,
  refreshOwed,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/captures.ts'
import { updateFrameFrozen } from '../../../../sdk-core/src/lighting/surfaceAtlas/lightingMath.ts'
import { advanceFrame } from '../../../../sdk-core/src/lighting/surfaceAtlas/update.ts'
import type { SurfaceAtlasFrameState } from './frame.ts'

/** What a read of the image's account takes in, written in place: compared with the record last
 *  published, and copied into a new one only where a value moved. */
const read: SurfaceAtlasFrameMetrics = {
  atlasSide: 0,
  captureSide: 0,
  bytes: 0,
  placements: 0,
  meshImprints: 0,
  imprints: 0,
  pagesUsed: 0,
  pagesTotal: 0,
  captured: 0,
  copied: 0,
  refreshed: 0,
  waiting: 0,
  meshImprintsToAdd: 0,
  lockedImprintsToUpdate: 0,
  hiResPagesToAdd: 0,
  desiredTexels: 0,
  placementsPolled: 0,
  placementsCulled: 0,
  imprintsAsked: 0,
  answersRead: 0,
  raster: false,
  why: null,
  compressed: false,
  compressionWhy: null,
}

/** Whether the surface atlas's metrics `a` and `b` say the same. */
const sameMetrics = (a: SurfaceAtlasFrameMetrics, b: SurfaceAtlasFrameMetrics) =>
  a.atlasSide === b.atlasSide &&
  a.captureSide === b.captureSide &&
  a.bytes === b.bytes &&
  a.placements === b.placements &&
  a.meshImprints === b.meshImprints &&
  a.imprints === b.imprints &&
  a.pagesUsed === b.pagesUsed &&
  a.pagesTotal === b.pagesTotal &&
  a.captured === b.captured &&
  a.copied === b.copied &&
  a.refreshed === b.refreshed &&
  a.waiting === b.waiting &&
  a.meshImprintsToAdd === b.meshImprintsToAdd &&
  a.lockedImprintsToUpdate === b.lockedImprintsToUpdate &&
  a.hiResPagesToAdd === b.hiResPagesToAdd &&
  a.desiredTexels === b.desiredTexels &&
  a.placementsPolled === b.placementsPolled &&
  a.placementsCulled === b.placementsCulled &&
  a.imprintsAsked === b.imprintsAsked &&
  a.answersRead === b.answersRead &&
  a.raster === b.raster &&
  a.why === b.why &&
  a.compressed === b.compressed &&
  a.compressionWhy === b.compressionWhy

/** The account of the last image: the record the state last published (`state.metrics`) while no
 *  value moved, so an image at rest makes none; a new one where one did, the one a caller holds
 *  never rewritten. */
export function metricsOf(
  state: SurfaceAtlasFrameState,
  account: Pick<SurfaceAtlasFrameMetrics, 'captured' | 'copied' | 'refreshed' | 'waiting'>,
  heldBack = 0,
): SurfaceAtlasFrameMetrics {
  const { cache, atlases, shading, tables } = state
  const pagesTotal = cache.allocator.pagesX * cache.allocator.pagesY
  read.atlasSide = atlases?.side ?? 0
  read.captureSide = atlases?.captureSide ?? 0
  read.bytes = (atlases?.bytes ?? 0) + (shading?.bytes ?? 0) + tables.bytes
  read.placements = state.placements.count
  read.meshImprints = cache.meshImprints.length
  read.imprints = cache.imprints.length
  read.pagesUsed = pagesTotal - cache.allocator.freePages()
  read.pagesTotal = pagesTotal
  read.captured = account.captured
  read.copied = account.copied
  read.refreshed = account.refreshed
  // The pages asked again, and the refusals of an object held back for its textures (`texturesPending`).
  read.waiting = account.waiting + heldBack
  read.meshImprintsToAdd = cache.stats.meshImprintsToAdd
  read.lockedImprintsToUpdate = cache.stats.lockedImprintsToUpdate
  read.hiResPagesToAdd = cache.stats.hiResPagesToAdd
  read.desiredTexels = cache.stats.desiredTexels
  read.placementsPolled = state.placements.polled
  read.placementsCulled = cache.stats.placementsCulled
  read.imprintsAsked = cache.stats.imprintsAsked
  read.answersRead = cache.stats.answersRead
  read.raster = !state.raster.failure
  read.why = state.why
  read.compressed = atlases?.compressed ?? false
  read.compressionWhy = state.compressionWhy
  const last = state.metrics
  return last && sameMetrics(last, read) ? last : { ...read }
}

/** Whether a page owes a capture: one captured before what every imprint draws last changed, which the refresh owes, or one asked to be captured again
 *  (`recaptureOwed`: a material written, what it read landed). The frame is not held before it has one, or a still view would keep what was drawn
 *  from the parents of what landed. */
export const imprintsOwed = ({
  cache,
  imprintsOwedAt,
}: Pick<SurfaceAtlasFrameState, 'cache' | 'imprintsOwedAt'>) =>
  refreshOwed(cache, imprintsOwedAt) || recaptureOwed(cache)

/** What closes an image: why the capture or the raster could not be made, if they could not; whether
 *  the cache still waits for work; the clock; the image's metrics from its `account`. */
export function closeImage(
  state: SurfaceAtlasFrameState,
  account: Parameters<typeof metricsOf>[1],
  heldBack: number,
) {
  const { cache, raster } = state
  if (state.shading?.failure)
    state.why = `the capture's shading could not be made: ${String(state.shading.failure)}`
  else if (raster.failure)
    state.why = `the imprints' raster could not be made: ${String(raster.failure)}`
  // The requests the image left; the refresh of the pages captured longest ago goes on whatever the view
  // does, and keeps nothing unheld but what the imprints owe (`imprintsOwed`): it leaves the light of its pages (`CapturePage.refresh`).
  const { meshImprintsToAdd, lockedImprintsToUpdate, hiResPagesToAdd } = cache.stats
  // Work left: imprints to add or update, pages asked again, or an object held back for its textures — which land between two images and are
  // captured by the next, so the frame must not be held before it; what landed that the imprints have not followed yet (`landingFollow.ts`). The GPU's update of the scene (`surfaceAtlasGpuDrivenUpdate`) answers a few images late: the frame is not held until its lists are quiet.
  state.busy =
    meshImprintsToAdd + lockedImprintsToUpdate + hiResPagesToAdd > 0 ||
    account.waiting + heldBack > 0 ||
    state.landings.waiting ||
    !!state.gpuDriven?.settling ||
    state.raster.asking() ||
    imprintsOwed(state)
  // A frozen cache or update frame keeps the clock where it is (`surfaceAtlasFreeze`, `surfaceAtlasFreezeUpdateFrame`).
  if (!updateFrameFrozen(state.settings)) advanceFrame(cache)
  state.updated = true
  state.metrics = metricsOf(state, account, heldBack)
}
