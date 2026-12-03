// The shadow maps' counters, stage times and memory, as the stats panel lists them, and the
// diagnostics a set keeps of its last frame.
import type { GpuPassTimings } from '../../../../../../sdk-core/src/contracts/metrics.ts'
import type { ShadowFrameMetrics } from '../../../../../../sdk-core/src/contracts/shadowMetrics.ts'
import type { GpuTimingSample } from '../../../../diagnostic/time/gpu/types.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { PAGED_SHADOW_STAGES } from '../../../../diagnostic/world/metricKeys.ts'
import {
  BUILD_PASS,
  RENDER_LABEL,
  PAGED_SHADOW_PASS_PREFIX,
} from '../../../../diagnostic/time/stage/passLabels.ts'
import { gpuTotalsBy } from '../../../../diagnostic/time/stage/mapping.ts'
import { passWindowMs } from '../../../../diagnostic/time/gpu/spans.ts'
import type {
  EnginePagedShadow,
  PagedShadowRenderStats,
} from '../../../../modules/shadows/engine.ts'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { heldMaskBytes } from './pagedShadowMask.ts'
import {
  pagedShadowHairProjectionBytes,
  pagedShadowProjectionHeldBytes,
  pagedShadowRenderContextBytes,
  pagedShadowThrottleBytes,
} from '../setHeld.ts'
import { denoiseHeldBytes } from '../denoise/denoiseHeld.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** The diagnostics of a set's last frame (`EnginePagedShadow.stats`). */
export interface PagedShadowEngineStats {
  lights: number
  /** The frame's maps and the page-table blocks their tables take (`tableBlocks.ts`). */
  maps: number
  tableBlocks: number
  projectionPasses: number
  render: PagedShadowRenderStats | undefined
  invalidationThreads: number
  pressureBiasStat: number
  freePages: number
  /** Pages requested / newly allocated / cached (static + dynamic) / cleared then rendered. */
  requestedPages: number
  allocatedPages: number
  cachedPages: number
  renderedPages: number
  /** Pool pages left with no word, and cached pages kept for the cull of the offsets allowed on them. */
  emptyPages: number
  wpoConsideredPages: number
}

/** The diagnostics of a set that counted nothing: before its first frame, or after a frame that
 *  shadowed no light. */
const NO_STATS: Readonly<PagedShadowEngineStats> = Object.freeze({
  lights: 0,
  maps: 0,
  tableBlocks: 0,
  projectionPasses: 0,
  render: undefined,
  invalidationThreads: 0,
  pressureBiasStat: 0,
  freePages: 0,
  requestedPages: 0,
  allocatedPages: 0,
  cachedPages: 0,
  renderedPages: 0,
  emptyPages: 0,
  wpoConsideredPages: 0,
})

/** A set's diagnostics before its first frame. */
export const createPagedShadowEngineStats = (): PagedShadowEngineStats => ({ ...NO_STATS })

/** `stats` zeroed in place: the object the panel and the inspection hold stays the same. */
export const resetPagedShadowEngineStats = (stats: PagedShadowEngineStats) =>
  void Object.assign(stats, NO_STATS)

/** Bytes freeing `pagedShadow` gives back (`destroyEnginePagedShadow`): its set, mask, projection views and blue
 *  noise, raster lists and its mask denoise's ring, tile lists and images (`denoiseHeldBytes`),
 *  each as the device ledger counted it. */
export const enginePagedShadowBytes = (pagedShadow: EnginePagedShadow) =>
  pagedShadow.res.bytes +
  pagedShadowProjectionHeldBytes(pagedShadow.res) +
  pagedShadowHairProjectionBytes(pagedShadow.res) +
  heldMaskBytes(pagedShadow) +
  pagedShadowRenderContextBytes(pagedShadow.res) +
  pagedShadowThrottleBytes(pagedShadow.res) +
  denoiseHeldBytes(pagedShadow)

/** GPU bytes the shadows hold: the paged shadow maps — their set, mask, mask denoise and raster
 *  lists (`enginePagedShadowBytes`, what freeing them gives back). The shadows' term of the
 *  budget's admission (`fundFrameTargets`) and the stats' shadow memory: one count, disjoint from
 *  the screen images (`gpuFrameTargetBytes`). */
export const shadowHeldBytes = ({ lights }: WebgpuPagesRuntime) =>
  lights.pagedShadow ? enginePagedShadowBytes(lights.pagedShadow) : 0

type PagedShadowStage = (typeof PAGED_SHADOW_STAGES)[number]

/** paged shadow map stage of a timed pass, by its label; none for a pass of another stage. */
function pagedShadowStage(name: string): PagedShadowStage | undefined {
  if (!name.startsWith(PAGED_SHADOW_PASS_PREFIX)) return undefined
  const kernel = name.slice(PAGED_SHADOW_PASS_PREFIX.length)
  if (kernel.startsWith('invalidate')) return 'shadowPagedMapInvalidationMs'
  // The marking is one pass (`pagedShadowEncode.ts`), the page address update and the clears in it.
  if (kernel.startsWith('mark')) return 'shadowPagedMapMarkingMs'
  if (kernel.startsWith('render')) return 'shadowPagedMapRenderMs'
  if (kernel.startsWith('projection')) return 'shadowPagedMapProjectionMs'
  return 'shadowPagedMapPageManagementMs'
}

/** The stage times of the last sample: made once an image, read by the metrics each time; the
 *  sample is its session's, let go at its close. */
const timed = frameRecord({
  sample: undefined as GpuPassTimings | null | undefined,
  stages: undefined as Record<PagedShadowStage, number | null> | undefined,
})

function stageTimes(sample: GpuPassTimings | null | undefined) {
  if (timed.stages && sample === timed.sample) return timed.stages
  const totals = gpuTotalsBy(sample, pagedShadowStage),
    times = {} as Record<PagedShadowStage, number | null>
  for (const stage of PAGED_SHADOW_STAGES) times[stage] = totals.get(stage) ?? null
  timed.sample = sample
  return (timed.stages = times)
}

/** Whether a timed pass is of the shadow raster's budget: the raster's passes (`pagedShadow.render…`: the
 *  descent runs in their culls) and the occlusion pyramid's build. */
const budgetedPass = (name: string) => name.startsWith(RENDER_LABEL) || name === BUILD_PASS.label

/** The GPU time of the shadow raster in `sample`: the window of its passes, their gaps included
 *  (`passWindowMs`: 0 where none ran, null where no usable time). What the shadow raster's time
 *  budget is fitted to (`shadowDynamicResolutionTimeBudgetMs`). */
export const pagedShadowRenderMs = (sample: GpuTimingSample | null | undefined) =>
  passWindowMs(sample, budgetedPass)

/** The maps' metrics as the stats panel lists them, each `null` where the shadows hold none. */
type PagedShadowFrameMetrics = Pick<
  ShadowFrameMetrics,
  | 'shadowPoolBytes'
  | 'shadowResolutionBias'
  | 'shadowPagedMapLights'
  | 'shadowPagedMapCount'
  | 'shadowPagedMapPagesRequested'
  | 'shadowPagedMapPagesAllocated'
  | 'shadowPagedMapPagesCached'
  | 'shadowPagedMapPagesRendered'
  | 'shadowPagedMapPagesEmpty'
  | 'shadowPagedMapPagesWpoConsidered'
  | 'shadowPagedMapFreePages'
  | 'shadowPagedMapLodBias'
  | 'shadowPagedMapProjectionPasses'
  | 'shadowPagedMapRootsNoted'
  | 'shadowPagedMapRootsBoxed'
  | 'shadowPagedMapOverflowFlags'
  | PagedShadowStage
>

/** The page counters of the last frame (`counted`, the set's stats where its counters are on), null
 *  where they are off. */
function writePageCounters(
  counted: PagedShadowEngineStats | undefined,
  out: PagedShadowFrameMetrics,
) {
  out.shadowPagedMapPagesRequested = counted?.requestedPages ?? null
  out.shadowPagedMapPagesAllocated = counted?.allocatedPages ?? null
  out.shadowPagedMapPagesCached = counted?.cachedPages ?? null
  out.shadowPagedMapPagesRendered = counted?.renderedPages ?? null
  out.shadowPagedMapPagesEmpty = counted?.emptyPages ?? null
  out.shadowPagedMapPagesWpoConsidered = counted?.wpoConsideredPages ?? null
}

/** The frame's paged shadow map counters and stage times, as the stats panel lists them (`shadow…`), written into
 *  `out`: each stage the own shares of its passes (`gpuTotalsBy`), as every stage of the profile, so
 *  no stage passes the image however the device overlaps them. */
export function pagedShadowFrameMetrics(
  rt: WebgpuPagesRuntime,
  sample: GpuPassTimings | null | undefined,
  out: PagedShadowFrameMetrics,
) {
  const pagedShadow = rt.lights.pagedShadow,
    times = stageTimes(sample)
  const s = pagedShadow?.stats,
    counted = pagedShadow?.countersOn ? s : undefined
  out.shadowPoolBytes = pagedShadow ? shadowHeldBytes(rt) : null
  // How far the shadows draw coarser than they ask because of their page pool, what the
  // reference mode's `assertFullShadowPool` refuses above 0: the halvings the GPU budget took
  // off the full pool (`ShadowMemory.bias`, `pagedShadowGrant.ts`), plus the levels the pool's fill
  // raised every map's resolution bias by (`PagedShadowCacheManager.readPoolFeedback`, 0 once its fall
  // ends: it lands on none). 0 when the full pool draws
  // every page at the level asked.
  out.shadowResolutionBias = s ? rt.lights.memory.bias + s.pressureBiasStat : null
  out.shadowPagedMapLights = s?.lights ?? null
  out.shadowPagedMapCount = s ? s.maps : null
  writePageCounters(counted, out)
  out.shadowPagedMapFreePages = s?.freePages ?? null
  out.shadowPagedMapLodBias = s?.pressureBiasStat ?? null
  out.shadowPagedMapProjectionPasses = s?.projectionPasses ?? null
  // The placement worlds noted moved and the root boxes derived, in all: their difference per image
  // says whether a moved placement reached the diff of the instances' boxes (`castDiff.ts`).
  out.shadowPagedMapRootsNoted = pagedShadow ? (rt.rootWorlds?.noted ?? 0) : null
  out.shadowPagedMapRootsBoxed = pagedShadow ? (rt.rootBoxes?.boxed ?? 0) : null
  // Reported when the option lets the overflows show (`shadowAllowScreenOverflowMessages`).
  out.shadowPagedMapOverflowFlags = pagedShadow
    ? readShadowSetting(rt, 'shadowAllowScreenOverflowMessages')
      ? pagedShadow.overflow.recent(performance.now())
      : 0
    : null
  out.shadowPagedMapInvalidationMs = times.shadowPagedMapInvalidationMs
  out.shadowPagedMapMarkingMs = times.shadowPagedMapMarkingMs
  out.shadowPagedMapPageManagementMs = times.shadowPagedMapPageManagementMs
  out.shadowPagedMapRenderMs = times.shadowPagedMapRenderMs
  out.shadowPagedMapProjectionMs = times.shadowPagedMapProjectionMs
}
