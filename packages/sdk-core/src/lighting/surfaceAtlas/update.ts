import type { SurfaceAtlasSettings } from '../../contracts/surfaceAtlasOptions.ts'
import { imprintLimits } from './imprintResolution.ts'
import { evictWholeAtlas, processRequests, type CaptureWork } from './captures.ts'
import { followEyes } from './eyeTravel.ts'
import type { Feedback } from './feedback.ts'
import { applySceneOps, type SceneOps } from './gpuDriven.ts'
import { cullPlacements } from './placementCull.ts'
import { removeAllMeshImprints, updateAtlasSize } from './placements.ts'
import { maxTileCapturesPerFrame, planRequests, type ImprintView } from './requests.ts'
import type { SurfaceAtlas } from './state.ts'

/**
 * THE IMAGE'S UPDATE of the surface atlas, on the CPU: the one call that serves a view
 * (`updateSurfaceAtlas`), and the two clocks the passes after it advance.
 *
 * In the order of the steps: the settings are taken; the atlas is made again if its size or its kind
 * (compressed or not) or the pre-exposure of the imprints' light changed, and emptied if the sharing or the downsampling was switched, a reset is asked, or at every image while
 * `surfaceAtlasRecaptureEveryFrame` is on (the optional pages leave first when asked); the
 * tables are consolidated; the eyes' odometer reads the image's eyes (`followEyes`); the placements are given mesh
 * imprints or lose them (`cullPlacements`); the law is asked about the imprints whose answers the eyes or a change may have
 * moved, the feedback read, the requests cut at the budget (`planRequests`); and the requests are served
 * (`processRequests`). What comes out is what the GPU does: the pages to capture or copy.
 */

/** The view an image is served for. */
export interface UpdateView extends ImprintView {
  /** The feedback of the rays an earlier image made, read back, when one has arrived. */
  readonly feedback?: Feedback
  /** Whether a placement's mesh can be drawn yet: its clusters are resident. True by default. */
  readonly ready?: (placement: number) => boolean
  /** Whether the atlas the pages go to keeps its albedo, normal and emission in blocks; false by default. */
  readonly compressed?: boolean
  /** The pre-exposure the imprints' light is stored under (`cachedLightingPreExposure`); the atlas is made again when it changes. Unchanged by default. */
  readonly preExposure?: number
  /** The format the atlas stores its light in (`lightingDataFormat` on the device: a name the host chooses); the atlas is made again, and the imprints leave it, when it changes. Unchanged by default. */
  readonly light?: string
  /** Whether the debugging reset is asked for this image (`surfaceAtlasReset` turned on, or an image that is a multiple of `surfaceAtlasResetEveryNthFrame`): the atlas and the imprints are emptied. */
  readonly reset?: boolean
  /** With `surfaceAtlasGpuDrivenUpdate`, the lists the GPU's pass wrote that an earlier image's copy brought back, when one has arrived: the placements to give mesh imprints and to take them from, in place of the CPU's test. */
  readonly sceneOps?: SceneOps
  /** Whether what the surfaces show changed this image without a material being written: what landed settled, a graph runs on the time. */
  readonly surfacesChanged?: boolean
  /** Whether the optional pages are asked to leave the atlas this image (`surfaceAtlasForceEvictHiResPages` turned on). */
  readonly evictFinePages?: boolean
}

/** Joins the runs given back in the cache's tables. */
function consolidate(cache: SurfaceAtlas) {
  cache.imprints.consolidate()
  cache.meshImprints.consolidate()
  cache.pages.consolidate()
}

/**
 * Serves the image: updates the imprints of the scene for `view` under `settings` and returns what the
 * GPU must capture. `work.reset` says the atlas was remade or emptied, and its textures start again.
 * The records the passes changed are listed in `cache.changes`, for the upload.
 */
export function updateSurfaceAtlas(
  cache: SurfaceAtlas,
  settings: SurfaceAtlasSettings,
  view: UpdateView,
): CaptureWork {
  cache.settings = settings
  const switched =
    settings.surfaceAtlasRecaptureEveryFrame ||
    !!view.reset ||
    cache.allowImprintSharing !== settings.surfaceAtlasAllowImprintSharing ||
    cache.allowDownsampleFromSelf !== settings.surfaceAtlasAllowImprintDownsampleFromSelf
  cache.allowImprintSharing = settings.surfaceAtlasAllowImprintSharing
  cache.allowDownsampleFromSelf = settings.surfaceAtlasAllowImprintDownsampleFromSelf
  const remade = updateAtlasSize(
    cache,
    view.compressed ?? false,
    view.preExposure ?? cache.preExposure,
    view.light ?? cache.light,
  )
  consolidate(cache)
  if (view.evictFinePages) evictWholeAtlas(cache)
  if (switched) removeAllMeshImprints(cache)
  cache.stats.meshImprintsToAdd = 0
  cache.stats.lockedImprintsToUpdate = 0
  cache.stats.hiResPagesToAdd = 0
  cache.stats.placementsCulled = 0
  cache.stats.imprintsAsked = 0
  cache.stats.answersRead = 0
  // The GPU's lists come a few images apart: their counts stay until the next list is applied.
  if (!settings.surfaceAtlasGpuDrivenUpdate) {
    cache.stats.addOps.fill(0)
    cache.stats.removeOps.fill(0)
    cache.changes.groups.clear()
  }
  if (view.surfacesChanged) cache.surfacesChangedAt = cache.frame
  const budget = maxTileCapturesPerFrame(settings)
  let work: CaptureWork = { pages: [], texels: 0, hasImprintCopy: false, reset: false }
  if (budget > 0) {
    const limits = imprintLimits(settings, view.orthographic, view.reach)
    followEyes(cache.travel, view.origins, limits, view.addTranslucent ?? false)
    if (settings.surfaceAtlasGpuDrivenUpdate) {
      if (view.sceneOps) applySceneOps(cache, view.sceneOps, view, limits)
    } else cullPlacements(cache, view, limits)
    const requests = planRequests(cache, view, limits, view.feedback)
    work = processRequests(cache, requests, budget, view.ready)
  }
  work.reset = remade || switched
  return work
}

/** Moves the update clock on by an image — the clock of captures, and of the light's updates —: the
 *  lighting pass of the image calls it, once. */
export function advanceFrame(cache: SurfaceAtlas) {
  cache.frame = (cache.frame + 1) >>> 0 || 1
}

/** Moves the feedback clock on by an image: the clock of the pages' last reads, advanced when the image
 *  submitted its feedback. */
export function advanceFeedbackFrame(cache: SurfaceAtlas) {
  cache.feedbackFrame++
}
