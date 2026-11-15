// The shadow maps' counters, stage times and memory, as the stats panel lists them, and the
// diagnostics a set keeps of its last frame.
import type { GpuPassTimings } from '../../../../../../sdk-core/src/contracts/metrics.ts'
import type { ShadowFrameMetrics } from '../../../../../../sdk-core/src/contracts/shadowMetrics.ts'
import type { GpuTimingSample } from '../../../../diagnostic/time/gpu/types.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { VSM_STAGES } from '../../../../diagnostic/world/metricKeys.ts'
import { VSM_PASS_PREFIX } from '../../../../diagnostic/time/stage/passLabels.ts'
import { gpuTotalsBy } from '../../../../diagnostic/time/stage/mapping.ts'
import { passWindowMs } from '../../../../diagnostic/time/gpu/spans.ts'
import { RENDER_LABEL } from '../render/renderPipes.ts'
import { BUILD_PASS } from '../occlusion/occlusionPass.ts'
import type { EngineVsm } from './engineVsm.ts'
import { readShadowSetting } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { heldMaskBytes } from './vsmMask.ts'
import { vsmHairProjectionBytes } from '../projection/hairProjectionPass.ts'
import { vsmProjectionHeldBytes } from '../projection/projectionStore.ts'
import { vsmRenderContextBytes, type VsmRenderStats } from '../render/renderPass.ts'
import { vsmThrottleBytes } from '../throttle.ts'
import { denoiseHeldBytes } from '../denoise/denoisePass.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** The diagnostics of a set's last frame (`EngineVsm.stats`). */
export interface VsmEngineStats {
  lights: number
  /** The frame's maps and the page-table blocks their tables take (`tableBlocks.ts`). */
  maps: number
  tableBlocks: number
  projectionPasses: number
  render: VsmRenderStats | undefined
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
const NO_STATS: Readonly<VsmEngineStats> = Object.freeze({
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
export const createVsmEngineStats = (): VsmEngineStats => ({ ...NO_STATS })

/** `stats` zeroed in place: the object the panel and the inspection hold stays the same. */
export const resetVsmEngineStats = (stats: VsmEngineStats) => void Object.assign(stats, NO_STATS)

/** Bytes freeing `vsm` gives back (`destroyEngineVsm`): its set, mask, projection views and blue
 *  noise, raster lists and its mask denoise's ring, tile lists and images (`denoiseHeldBytes`),
 *  each as the device ledger counted it. */
export const engineVsmBytes = (vsm: EngineVsm) =>
  vsm.res.bytes +
  vsmProjectionHeldBytes(vsm.res) +
  vsmHairProjectionBytes(vsm.res) +
  heldMaskBytes(vsm) +
  vsmRenderContextBytes(vsm.res) +
  vsmThrottleBytes(vsm.res) +
  denoiseHeldBytes(vsm)

/** GPU bytes the shadows hold: the virtual shadow maps — their set, mask, mask denoise and raster
 *  lists (`engineVsmBytes`, what freeing them gives back). The shadows' term of the
 *  budget's admission (`fundFrameTargets`) and the stats' shadow memory: one count, disjoint from
 *  the screen images (`gpuFrameTargetBytes`). */
export const shadowHeldBytes = ({ lights }: WebgpuPagesRuntime) =>
  lights.vsm ? engineVsmBytes(lights.vsm) : 0

type VsmStage = (typeof VSM_STAGES)[number]

/** VSM stage of a timed pass, by its label; none for a pass of another stage. */
function vsmStage(name: string): VsmStage | undefined {
  if (!name.startsWith(VSM_PASS_PREFIX)) return undefined
  const kernel = name.slice(VSM_PASS_PREFIX.length)
  if (kernel.startsWith('invalidate')) return 'shadowVsmInvalidationMs'
  // The marking is one pass (`vsmEncode.ts`), the page address update and the clears in it.
  if (kernel.startsWith('mark')) return 'shadowVsmMarkingMs'
  if (kernel.startsWith('render')) return 'shadowVsmRenderMs'
  if (kernel.startsWith('projection')) return 'shadowVsmProjectionMs'
  return 'shadowVsmPageManagementMs'
}

/** The stage times of the last sample: made once an image, read by the metrics each time; the
 *  sample is its session's, let go at its close. */
const timed = frameRecord({
  sample: undefined as GpuPassTimings | null | undefined,
  stages: undefined as Record<VsmStage, number | null> | undefined,
})

function stageTimes(sample: GpuPassTimings | null | undefined) {
  if (timed.stages && sample === timed.sample) return timed.stages
  const totals = gpuTotalsBy(sample, vsmStage),
    times = {} as Record<VsmStage, number | null>
  for (const stage of VSM_STAGES) times[stage] = totals.get(stage) ?? null
  timed.sample = sample
  return (timed.stages = times)
}

/** Whether a timed pass is of the shadow raster's budget: the raster's passes (`vsm.render…`: the
 *  descent runs in their culls) and the occlusion pyramid's build. */
const budgetedPass = (name: string) => name.startsWith(RENDER_LABEL) || name === BUILD_PASS.label

/** The GPU time of the shadow raster in `sample`: the window of its passes, their gaps included
 *  (`passWindowMs`: 0 where none ran, null where no usable time). What the shadow raster's time
 *  budget is fitted to (`shadowDynamicResolutionTimeBudgetMs`). */
export const vsmRenderMs = (sample: GpuTimingSample | null | undefined) =>
  passWindowMs(sample, budgetedPass)

/** The maps' metrics as the stats panel lists them, each `null` where the shadows hold none. */
type VsmFrameMetrics = Pick<
  ShadowFrameMetrics,
  | 'shadowPoolBytes'
  | 'shadowResolutionBias'
  | 'shadowVsmLights'
  | 'shadowVsmMaps'
  | 'shadowVsmPagesRequested'
  | 'shadowVsmPagesAllocated'
  | 'shadowVsmPagesCached'
  | 'shadowVsmPagesRendered'
  | 'shadowVsmPagesEmpty'
  | 'shadowVsmPagesWpoConsidered'
  | 'shadowVsmFreePages'
  | 'shadowVsmLodBias'
  | 'shadowVsmProjectionPasses'
  | 'shadowVsmRootsNoted'
  | 'shadowVsmRootsBoxed'
  | 'shadowVsmOverflowFlags'
  | VsmStage
>

/** The page counters of the last frame (`counted`, the set's stats where its counters are on), null
 *  where they are off. */
function writePageCounters(counted: VsmEngineStats | undefined, out: VsmFrameMetrics) {
  out.shadowVsmPagesRequested = counted?.requestedPages ?? null
  out.shadowVsmPagesAllocated = counted?.allocatedPages ?? null
  out.shadowVsmPagesCached = counted?.cachedPages ?? null
  out.shadowVsmPagesRendered = counted?.renderedPages ?? null
  out.shadowVsmPagesEmpty = counted?.emptyPages ?? null
  out.shadowVsmPagesWpoConsidered = counted?.wpoConsideredPages ?? null
}

/** The frame's VSM counters and stage times, as the stats panel lists them (`shadow…`), written into
 *  `out`: each stage the own shares of its passes (`gpuTotalsBy`), as every stage of the profile, so
 *  no stage passes the image however the device overlaps them. */
export function vsmFrameMetrics(
  rt: WebgpuPagesRuntime,
  sample: GpuPassTimings | null | undefined,
  out: VsmFrameMetrics,
) {
  const vsm = rt.lights.vsm,
    times = stageTimes(sample)
  const s = vsm?.stats,
    counted = vsm?.countersOn ? s : undefined
  out.shadowPoolBytes = vsm ? shadowHeldBytes(rt) : null
  // How far the shadows draw coarser than they ask because of their page pool, what the
  // reference mode's `assertFullShadowPool` refuses above 0: the halvings the GPU budget took
  // off the full pool (`ShadowMemory.bias`, `vsmGrant.ts`), plus the levels the pool's fill
  // raised every map's resolution bias by (`VsmCacheManager.readPoolFeedback`, 0 once its fall
  // ends: it lands on none). 0 when the full pool draws
  // every page at the level asked.
  out.shadowResolutionBias = s ? rt.lights.memory.bias + s.pressureBiasStat : null
  out.shadowVsmLights = s?.lights ?? null
  out.shadowVsmMaps = s ? s.maps : null
  writePageCounters(counted, out)
  out.shadowVsmFreePages = s?.freePages ?? null
  out.shadowVsmLodBias = s?.pressureBiasStat ?? null
  out.shadowVsmProjectionPasses = s?.projectionPasses ?? null
  // The placement worlds noted moved and the root boxes derived, in all: their difference per image
  // says whether a moved placement reached the diff of the instances' boxes (`castDiff.ts`).
  out.shadowVsmRootsNoted = vsm ? (rt.rootWorlds?.noted ?? 0) : null
  out.shadowVsmRootsBoxed = vsm ? (rt.rootBoxes?.boxed ?? 0) : null
  // Reported when the option lets the overflows show (`shadowAllowScreenOverflowMessages`).
  out.shadowVsmOverflowFlags = vsm
    ? readShadowSetting(rt, 'shadowAllowScreenOverflowMessages')
      ? vsm.overflow.recent(performance.now())
      : 0
    : null
  out.shadowVsmInvalidationMs = times.shadowVsmInvalidationMs
  out.shadowVsmMarkingMs = times.shadowVsmMarkingMs
  out.shadowVsmPageManagementMs = times.shadowVsmPageManagementMs
  out.shadowVsmRenderMs = times.shadowVsmRenderMs
  out.shadowVsmProjectionMs = times.shadowVsmProjectionMs
}
