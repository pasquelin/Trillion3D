/**
 * The engine's shadows: the paged shadow maps (`../`), in their frame order,
 * encoded in the direct-lighting step after the visibility and material passes, before the
 * lighting pass that reads the mask:
 *
 *   invalidation processing (change boxes, previous ids) → planPagedShadowMaps (CPU: clipmaps,
 *   local lights, ids, projection data) → instance page invalidation → pool page address
 *   update → page marking → page allocation build → non-cluster shadow map render → post render →
 *   projection (traced rays: the suns' pass, a layer of the suns' mask each, then the local lights' one
 *   pass, four bits a light in the pixel's mask) → lighting →
 *   translucent layers (their own traces) → feedback copy, mark rendered, frame data extraction.
 *
 * A shadowed light's `params.y` is the rank of its record in the projection's view and its two flags
 * (`shadowSliceOf`, `store.assignSlice`): a sun reads its layer of the suns' mask, a local light its
 * lane of the pixel's mask (`pagedShadowMaskLaneOf`), or, past the lanes the mask keeps, one sample of its own
 * map; −1 for a light with no paged shadow map this frame. The maps the lights take are `pagedShadowLightMaps.ts`'s, the mask
 * `pagedShadowMask.ts`'s.
 */
import { createStatsAccumulator, type PagedShadowStatsAccumulator } from '../statsAccumulate.ts'
import {
  createPagedShadowResources,
  type PagedShadowResources,
  pagedShadowNinthStorage,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { constructGpuResources } from '../../../../gpu/core/deviceLedger.ts'
import type { PagedShadowCastBoxes } from '../invalidation/castBoxes.ts'
import type { CastDiffAsk } from '../../../../lighting/shadows/casters/castDiff.ts'
import { forgetPagedShadowPages, type PagedShadowFrameEnd } from './pagedShadowFrameEnd.ts'
import { createPagedShadowFrameState, type PagedShadowFrameState } from '../frameState.ts'
import type { PagedShadowFramePlan } from '../frameSetup.ts'
import { createPagedShadowProjectionHold } from './pagedShadowProjectionHold.ts'
import { PagedShadowFeedbackReadback } from '../../../../lighting/shadows/pagedShadow/feedbackReadback.ts'
import type { PagedShadowCasterPeak } from '../../../../lighting/shadows/casters/casterRoom.ts'
import { PagedShadowOverflowLog } from '../overflowLog.ts'
import { createPagedShadowMarking, type PagedShadowMarking } from '../markingPass.ts'
import {
  DIRECTIONAL_IDS_BYTES,
  LIGHT_SLOTS,
  STATS_READBACKS,
} from '../../../../lighting/shadows/pagedShadow/bytes/passStateBytes.ts'
import { createReadbackRing, type ReadbackRing } from '../../../../gpu/core/readbackRing.ts'
import {
  createPagedShadowViewSettles,
  type PagedShadowSettle,
  type PagedShadowViewSettles,
} from '../../../../frame/backend/state/pagedShadowSettle.ts'
import {
  PAGED_SHADOW_COUNT_CLEARED,
  PAGED_SHADOW_COUNT_CLEARED_UNCACHED,
  PAGED_SHADOW_COUNTERS,
  PAGED_SHADOW_COUNT_DYNAMIC_KEPT,
  PAGED_SHADOW_COUNT_EMPTY_PAGES,
  PAGED_SHADOW_COUNT_GRANTED,
  PAGED_SHADOW_COUNT_WANTED,
  PAGED_SHADOW_COUNT_STATIC_KEPT,
  PAGED_SHADOW_COUNT_WPO_CONSIDERED,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import type { PagedShadowResourceOptions } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import type { PagedShadowFrameScratch } from './pagedShadowEncode.ts'
import type { PagedShadowRasterHeld } from './pagedShadowRasterScene.ts'
import type { PagedShadowMask } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowMask.ts'
import type { DenoiseState } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { sunMapsOf } from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowLightMaps.ts'
import {
  createPagedShadowEngineStats,
  resetPagedShadowEngineStats,
  type PagedShadowEngineStats,
} from '../../../../lighting/shadows/pagedShadow/frame/pagedShadowStats.ts'

/** What the engine keeps of the paged shadow maps between frames. */
export interface EnginePagedShadow {
  /** The device it was made on, where it is given back (`destroyEnginePagedShadow`). */
  readonly device: GPUDevice
  res: PagedShadowResources
  /** The clipmap maps the tables' receiver cover holds (`enginePagedShadowOptions`): more grow them. */
  sunMaps: number
  state: PagedShadowFrameState
  marking: PagedShadowMarking
  feedback: PagedShadowFeedbackReadback
  /** The overflows the frames saw, read back with the feedback. */
  overflow: PagedShadowOverflowLog
  /** i32 per light slot: its first paged shadow map id, −1 for none (marking's `lightPagedShadowIds`). */
  lightIds: GPUBuffer
  /** The words of `lightIds`, as the GPU reads them (−1 is 0xFFFFFFFF). */
  lightIdsData: Uint32Array<ArrayBuffer>
  directionalIds: GPUBuffer
  mask: PagedShadowMask | undefined
  /** What the mask was last projected from (`pagedShadowProjectionHold.ts`). */
  projectionHold: ReturnType<typeof createPagedShadowProjectionHold>
  /** This frame's plan, until `finishPagedShadowFrame` or its image dropped (`pagedShadowImageDropped`), with the
   *  raster's families the frame's pipelines were compiled for and whether the compute throttle's
   *  are too (`keepFramePlan`): the record every plan writes again (`planPagedShadowMaps`). */
  plan: PagedShadowFramePlan | undefined
  /** The stamp of the plan whose pages the raster drew (or that had none to draw), 0 for none — a
   *  plan's stamp is 1 at least: another plan's pages are not kept as cached
   *  (`finishPagedShadowMaps`). A stamp, as every frame's plan is the same record. */
  renderedStamp: number
  /** The memory limits already said for these maps, by what they held back. */
  said: Set<'raster' | 'mask' | 'atlas'>
  /** The frame a pool drawn short of the full one may ask to grow again at (`pagedShadowGrant.ts`). */
  regrowFrame: number
  /** The pool size the setting asked when the set was made (`pagedShadowAsked`): another size asked makes
   *  the set again, its cache dropped, as a pool whose size changed is. */
  poolAsked: number
  /** The box invalidation read before the plan, the maps the shadow changes stale
   *  (`pagedShadowCastMaps`), the previous frame's slot count, and the diff of the instances' boxes the frame
   *  encodes before it (`followRoots`). */
  pendingBoxes: PagedShadowCastBoxes | null
  pendingDiff: CastDiffAsk | null
  pendingCastMaps: Uint32Array | null
  prevSlots: number
  /** Page counters of the stats permutation, read back a few frames late. */
  statsReadback: ReadbackRing
  /** The stats accumulated over frames (`shadowAccumulateStats`, `../statsAccumulate.ts`). */
  accumulate: PagedShadowStatsAccumulator
  /** Whether the page management compiles the counters (needs 9 storage buffers a stage). */
  countersOn: boolean
  /** Whether the maps have settled for the view drawn now, and their contents' version: its own
   *  settle (`settles.current`, `../../../../frame/backend/state/pagedShadowSettle.ts`). */
  readonly settle: PagedShadowSettle
  /** The settle of each view: what its plans noted, and what reaches every view. */
  settles: PagedShadowViewSettles
  /** What its frames rebuild in place (`./pagedShadowEncode.ts`), made at its first frame. */
  frameScratch?: PagedShadowFrameScratch
  /** Whether the queue took the part of the image that carries its last frame end, and the hooks
   *  that part's encoder runs (`./pagedShadowFrameEnd.ts`), made at its first frame end. */
  frameEnd?: PagedShadowFrameEnd
  /** What its raster writes again at each frame (`./pagedShadowRasterScene.ts`), made at its first raster. */
  rasterScene?: PagedShadowRasterHeld
  /** What the shadow mask denoise keeps for its masks (`denoiseHeld.ts`, its passes' state): its uniform
   *  ring, tile lists and scratch images, made at its first filter, freed with it
   *  (`releasePagedShadowDenoise`). */
  denoise?: DenoiseState
  /** Diagnostics of the last frame. */
  stats: PagedShadowEngineStats
}

/** Lands the page counters `mapped` of the copy `staging` in `stats` (`pagedShadowSubmitted`) and in the
 *  views' `settles`: the pages drawn, those of the maps drawn uncached apart, in the settle of the
 *  view that stamped the copy (`PagedShadowViewSettles.land`). */
function readPagedShadowStats(
  settles: PagedShadowViewSettles,
  stats: EnginePagedShadow['stats'],
  mapped: ArrayBuffer,
  staging: GPUBuffer,
) {
  const words = new Uint32Array(mapped)
  stats.requestedPages = words[PAGED_SHADOW_COUNT_WANTED]
  stats.allocatedPages = words[PAGED_SHADOW_COUNT_GRANTED]
  stats.cachedPages = words[PAGED_SHADOW_COUNT_STATIC_KEPT] + words[PAGED_SHADOW_COUNT_DYNAMIC_KEPT]
  stats.emptyPages = words[PAGED_SHADOW_COUNT_EMPTY_PAGES]
  stats.wpoConsideredPages = words[PAGED_SHADOW_COUNT_WPO_CONSIDERED]
  const kept = words[PAGED_SHADOW_COUNT_CLEARED],
    uncached = words[PAGED_SHADOW_COUNT_CLEARED_UNCACHED]
  stats.renderedPages = kept + uncached
  settles.land(staging, kept, uncached)
}

/** The marking's light ids (`EnginePagedShadow.lightIds`): one i32 per light slot. */
export const lightIdsBuffer = (device: GPUDevice, size: number) =>
  device.createBuffer({
    label: 'pagedShadow.engine.lightIds',
    size,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })

/** Whether `device` takes the page management's counters, a ninth storage buffer a stage. */
export const pagedShadowCountersOn = pagedShadowNinthStorage

/** The engine's maps of `options` (`enginePagedShadowOptions`, at the pages `pagedShadowPoolWithin` drew), their
 *  settle kept for each view, the one drawn now named by `viewOf`, the casters each frame finds
 *  noted on the session's mark `casters` (`PagedShadowFeedbackReadback`): made whole, or nothing left made
 *  (`constructGpuResources`). */
export function createEnginePagedShadow(
  device: GPUDevice,
  options: PagedShadowResourceOptions,
  viewOf: () => string,
  casters?: PagedShadowCasterPeak,
): EnginePagedShadow {
  return constructGpuResources(device, () => {
    const res = createPagedShadowResources(device, options)
    const state = createPagedShadowFrameState(device, res)
    const lightIds = lightIdsBuffer(device, 4 * LIGHT_SLOTS)
    const directionalIds = device.createBuffer({
      label: 'pagedShadow.engine.directionalIds',
      size: DIRECTIONAL_IDS_BYTES,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
    const stats = createPagedShadowEngineStats()
    const overflow = new PagedShadowOverflowLog()
    const settles = createPagedShadowViewSettles(viewOf)
    return {
      device,
      res,
      sunMaps: sunMapsOf(options),
      state,
      marking: createPagedShadowMarking(device, res),
      feedback: new PagedShadowFeedbackReadback(device, state.cache, overflow, settles, casters),
      overflow,
      lightIds,
      lightIdsData: new Uint32Array(LIGHT_SLOTS),
      directionalIds,
      mask: undefined,
      projectionHold: createPagedShadowProjectionHold(),
      plan: undefined,
      renderedStamp: 0,
      said: new Set(),
      regrowFrame: 0,
      poolAsked: 0,
      pendingBoxes: null,
      pendingDiff: null,
      pendingCastMaps: null,
      prevSlots: 0,
      statsReadback: createReadbackRing(
        device,
        {
          label: 'pagedShadow.engine.statsReadback',
          bytes: PAGED_SHADOW_COUNTERS * 4,
          count: STATS_READBACKS,
        },
        (mapped, staging) => readPagedShadowStats(settles, stats, mapped, staging),
      ),
      accumulate: createStatsAccumulator(device),
      countersOn: pagedShadowCountersOn(device),
      get settle() {
        return settles.current
      },
      settles,
      stats,
    }
  })
}

/** The maps `pagedShadow` holds are kept while no light reads a shadow, their cache dropped: the pages in
 *  the pool are no longer known to match the casters (which change unseen), so they are forgotten
 *  (`forgetPagedShadowPages`). The plan, what it left pending and the frame's counts are forgotten: the set
 *  counts no light and no map, as a frame of no map does, and the frame `frame` settles every view's
 *  at once (`PagedShadowViewSettles.idle`). Every idle frame does it, and a repeat leaves the same state. */
export function dropEnginePagedShadowCache(pagedShadow: EnginePagedShadow, frame: number) {
  forgetPagedShadowPages(pagedShadow)
  pagedShadow.plan = undefined
  pagedShadow.renderedStamp = 0
  pagedShadow.pendingBoxes = null
  pagedShadow.pendingDiff = null
  pagedShadow.pendingCastMaps = null
  resetPagedShadowEngineStats(pagedShadow.stats)
  pagedShadow.settles.idle(frame)
}
