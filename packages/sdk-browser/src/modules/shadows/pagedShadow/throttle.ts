/**
 * THE COMPUTE THROTTLE (`throttleWgsl.ts` holds its kernels; the options are described in
 * `docs/SHADOWS.md`). The throttled cull counts the clusters it draws in each map, the frame keeps the
 * counts, and the next frame's kernels, run in its marking, carry them to its maps and add
 * their levels to the maps' bias in the projection records.
 *
 * What the CPU holds is the kernels' parameters and the buffers of the two frames that take turns by
 * the set's parity (`pagedShadowFrameParity`): made on the first throttled frame, freed with the set. Off,
 * nothing here is made, written or run.
 */
import { FLOAT32_MAX } from '../../../../../math/src/constants.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { saturate } from '../../../../../math/src/scalar/reals.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'
import { autoKernel } from '../../../gpu/core/computeStages.ts'
import { WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { markWrittenOnGpu, writeChanged } from '../../../gpu/core/writeChanged.ts'
import { grownByCopy } from '../../../gpu/core/tableGrowth.ts'
import { PAGED_SHADOW_PASS_PREFIX } from '../../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { buffersOf } from '../../../lighting/shadows/pagedShadow/setHeld.ts'
import {
  pagedShadowCountsClusters,
  pagedShadowThrottled,
} from '../../../lighting/shadows/pagedShadow/throttleRules.ts'
import { PAGED_SHADOW_PROJECTION_RECORD_BYTES } from '../../../lighting/shadows/pagedShadow/constants.ts'
import type { PagedShadowFrame } from './frame/pagedShadowProject.ts'
import { STORAGE } from './render/renderLists.ts'
import { pagedShadowFeedbackWords } from '../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import {
  pagedShadowFrameParity,
  pagedShadowFrameSetHeld,
  pagedShadowPerFrameSet,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import type {
  PagedShadowPerFrameSet,
  PagedShadowResources,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import {
  PAGED_SHADOW_THROTTLE_CLEAR_ENTRY,
  PAGED_SHADOW_THROTTLE_CLEAR_WGSL,
  PAGED_SHADOW_THROTTLE_PARAMS,
  PAGED_SHADOW_THROTTLE_PROCESS_ENTRY,
  PAGED_SHADOW_THROTTLE_PROCESS_WGSL,
  PAGED_SHADOW_THROTTLE_UPDATE_ENTRY,
  PAGED_SHADOW_THROTTLE_UPDATE_WGSL,
  pagedShadowThrottleWords,
} from './throttleWgsl.ts'

const LABEL = `${PAGED_SHADOW_PASS_PREFIX}throttle`

/** The kernels, once a device, compiled off the thread. */
const processKernel = autoKernel(
  `${LABEL}.process`,
  PAGED_SHADOW_THROTTLE_PROCESS_WGSL,
  PAGED_SHADOW_THROTTLE_PROCESS_ENTRY,
)
const clearKernel = autoKernel(
  `${LABEL}.clear`,
  PAGED_SHADOW_THROTTLE_CLEAR_WGSL,
  PAGED_SHADOW_THROTTLE_CLEAR_ENTRY,
)
const updateKernel = autoKernel(
  `${LABEL}.update`,
  PAGED_SHADOW_THROTTLE_UPDATE_WGSL,
  PAGED_SHADOW_THROTTLE_UPDATE_ENTRY,
)

/** The kernels as stages of the chain a frame waits for before it runs the throttle. */
export const pagedShadowThrottleStages = (device: GPUDevice) => [
  processKernel(device),
  updateKernel(device),
  clearKernel(device),
]

/** The throttle's buffers of a set: the two frames' that take turns, a frame writing the pair of its
 *  parity (`pagedShadowFrameParity`), the other being the previous frame's — the feedback (the clusters each map
 *  drew, written by the raster) and the throttle buffer (the counts carried to the new ids and the
 *  intensities). */
export interface PagedShadowThrottleState {
  device: GPUDevice
  mapSlots: number
  /** The words of the feedback of `mapSlots` maps. */
  feedbackWords: number
  feedback: [GPUBuffer, GPUBuffer]
  throttle: [GPUBuffer, GPUBuffer]
  params: GPUBuffer
  paramU32: Uint32Array<ArrayBuffer>
  paramF32: Float32Array<ArrayBuffer>
  /** The most levels the throttle may add to a sun's maps and to a local light's, rewritten by each frame. */
  maxBiases: [number, number]
  pipelines: {
    process: GPUComputePipeline
    update: GPUComputePipeline
    clear: GPUComputePipeline
  }
  /** Whether the previous frame ran the throttle and kept its maps: its pair is there to read. */
  prevKept: boolean
  /** Whether this frame runs the throttle (`encodePagedShadowThrottle` cleared its pair). */
  active: boolean
  groups: {
    process: PagedShadowPerFrameSet<GPUBindGroup>
    update: PagedShadowPerFrameSet<GPUBindGroup>
    clearThrottle: PagedShadowPerFrameSet<GPUBindGroup>
    clearFeedback: PagedShadowPerFrameSet<GPUBindGroup>
  }
}

/** The throttle's buffers of `res`: the ones it holds, or made now, sized by the set's map slots. A
 *  change of the slots makes them again, the previous frame's pair carried over
 *  (`carryPagedShadowThrottle`). For a frame the plan found the throttle's programs compiled for (the plan's
 *  `throttleReady`). */
export function pagedShadowThrottleState(
  device: GPUDevice,
  res: PagedShadowResources,
): PagedShadowThrottleState {
  const mapSlots = res.layout.mapSlots
  const held = res.throttle
  if (held?.mapSlots === mapSlots) return held
  const made = makePagedShadowThrottle(device, mapSlots)
  if (held) carryPagedShadowThrottle(held, made, 1 - pagedShadowFrameParity(res))
  return (res.throttle = made)
}

/** The throttle's buffers for `mapSlots` map slots, holding no frame. */
function makePagedShadowThrottle(device: GPUDevice, mapSlots: number): PagedShadowThrottleState {
  const feedbackWords = pagedShadowFeedbackWords(mapSlots),
    throttleWords = pagedShadowThrottleWords(mapSlots)
  const buffer = (name: string, words: number, usage = STORAGE()) =>
    device.createBuffer({ label: `${LABEL}.${name}`, size: 4 * words, usage })
  const paramData = new ArrayBuffer(4 * PAGED_SHADOW_THROTTLE_PARAMS.words)
  return {
    device,
    mapSlots,
    feedbackWords,
    feedback: [buffer('feedback0', feedbackWords), buffer('feedback1', feedbackWords)],
    throttle: [buffer('buffer0', throttleWords), buffer('buffer1', throttleWords)],
    params: buffer(
      'params',
      PAGED_SHADOW_THROTTLE_PARAMS.words,
      GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    ),
    paramU32: new Uint32Array(paramData),
    paramF32: new Float32Array(paramData),
    maxBiases: [0, 0],
    pipelines: {
      process: processKernel(device).get()!,
      update: updateKernel(device).get()!,
      clear: clearKernel(device).get()!,
    },
    prevKept: false,
    active: false,
    groups: {
      process: pagedShadowFrameSetHeld(),
      update: pagedShadowFrameSetHeld(),
      clearThrottle: pagedShadowFrameSetHeld(),
      clearFeedback: pagedShadowFrameSetHeld(),
    },
  }
}

/** The slots of the throttle changed, the buffers of `from` replaced by those of `to`: the pair of
 *  the previous frame (`previous`, a parity) copied whole into the new one, whose words of each map
 *  stand where they stood (`pagedShadowFeedbackWords`, `pagedShadowThrottleWords`), and the previous frame still the
 *  next one's previous (`prevKept`). The buffers of `from` are retired after the copy. A pair that
 *  does not fit the new buffers is not copied in part, the process kernel would read past its end:
 *  nothing is carried and the history restarts. */
function carryPagedShadowThrottle(
  from: PagedShadowThrottleState,
  to: PagedShadowThrottleState,
  previous: number,
) {
  const pairs = (['feedback', 'throttle'] as const).map(
    (key) => [from[key][previous], to[key][previous]] as const,
  )
  const fits = pairs.every(([old, grown]) => grown.size >= old.size)
  grownByCopy(
    from.device,
    buffersOf(from),
    fits
      ? (encoder) => {
          for (const [old, grown] of pairs) encoder.copyBufferToBuffer(old, 0, grown, 0, old.size)
        }
      : undefined,
    `${LABEL}.carry`,
  )
  to.prevKept = fits && from.prevKept
}

/** The frame is done (`keepPagedShadowFrame`): where it ran the throttle and kept its maps, the next frame
 *  reads its pair; else it has no previous buffers and skips the kernels. */
export function keepPagedShadowThrottle(
  res: { throttle?: Pick<PagedShadowThrottleState, 'prevKept' | 'active'> },
  mapsGranted: boolean,
) {
  const held = res.throttle
  if (!held) return
  held.prevKept = mapsGranted && held.active
  held.active = false
}

/** Gives the render-scale controller the time budget `budgetMs` of the shadow raster, every frame
 *  (the main view asks it, the views beside it share what it learnt), and returns the throttle's
 *  strength: what the controller gives up of the raster's fraction, 0 to 1; −1 where no time budget is
 *  named. */
export function askPagedShadowThrottleStrength(rt: WebgpuPagesRuntime, budgetMs: number) {
  const { views } = rt,
    { pagedShadow } = views.main.scale
  const fraction = views.active === views.main ? pagedShadow.ask(budgetMs) : pagedShadow.now
  return budgetMs > 0 ? saturate(1 - fraction) : -1
}

/** The most levels the throttle may add to a sun's maps and to a local light's, into `into`: the lower
 *  of the dynamic resolution's limit and the kind's own cap, less the pool's bias `pressureBias` (what
 *  that bias took of the limit is not the throttle's), never under 0. */
function pagedShadowThrottleMaxBiases(
  shadows: ShadowValues,
  pressureBias: number,
  into: [number, number],
) {
  const limit = shadows.shadowDynamicResolutionMaxResolutionLodBias
  const most = (cap: number) => Math.max(0, Math.min(limit, cap) - pressureBias)
  into[0] = most(shadows.shadowDynamicResolutionMaxComputeResolutionLodBiasDirectional)
  into[1] = most(shadows.shadowDynamicResolutionMaxComputeResolutionLodBiasLocal)
  return into
}

/** The kernels' parameters into `held.params`; no load budget is the greatest finite one. */
function writeParameters(
  { device, pagedShadow, plan, strength }: PagedShadowFrame,
  held: PagedShadowThrottleState,
) {
  const { shadows } = pagedShadow.state.maps,
    { paramU32: u, paramF32: f } = held,
    at = PAGED_SHADOW_THROTTLE_PARAMS.at
  const load = shadows.shadowDynamicResolutionLoadBudget
  const [directional, local] = pagedShadowThrottleMaxBiases(
    shadows,
    pagedShadow.state.cache.pressureBias,
    held.maxBiases,
  )
  u[at.nextCount] = plan.nextMapCount
  u[at.slotCount] = plan.projectionCount
  u[at.singleMaps] = plan.singleCount
  f[at.strength] = strength
  f[at.loadBudget] = load > 0 ? load : FLOAT32_MAX
  f[at.historyWeight] = shadows.shadowDynamicResolutionPerPagedShadowBiasHistoryWeight
  f[at.maxBiasDirectional] = directional
  f[at.maxBiasLocal] = local
  writeChanged(device, held.params, u, 0, PAGED_SHADOW_THROTTLE_PARAMS.words)
}

/** The group of a kernel: `label`, its pipeline, and the buffers of its bindings in order — the
 *  parameters, the previous pair's, this frame's, what else it reads — for the parity of the set. */
const kernelGroup =
  (
    label: string,
    pipelineOf: (held: PagedShadowThrottleState) => GPUComputePipeline,
    bindings: (
      held: PagedShadowThrottleState,
      res: PagedShadowResources,
      now: 0 | 1,
      before: number,
    ) => GPUBuffer[],
  ) =>
  (res: PagedShadowResources, held: PagedShadowThrottleState) => {
    const now = pagedShadowFrameParity(res)
    return held.device.createBindGroup({
      label: `${LABEL}.${label}`,
      layout: pipelineOf(held).getBindGroupLayout(0),
      entries: sequentialEntries(bindings(held, res, now, 1 - now).map((buffer) => ({ buffer }))),
    })
  }

/** The process kernel's: the previous pair's throttle buffer and feedback, the next-map data by
 *  previous id, this frame's throttle buffer. */
const processGroup = kernelGroup(
  'process',
  (held) => held.pipelines.process,
  (held, res, now, before) => [
    held.params,
    held.throttle[before],
    held.feedback[before],
    res.nextMaps,
    held.throttle[now],
  ],
)

/** The update kernel's: the previous pair's throttle buffer, this frame's, and the projection data
 *  it adds the bias to. */
const updateGroup = kernelGroup(
  'update',
  (held) => held.pipelines.update,
  (held, res, now, before) => [
    held.params,
    held.throttle[before],
    held.throttle[now],
    res.current.projectionData,
  ],
)

/** The clear kernel's: the buffer of this frame's pair that `buffer` names. */
const clearGroup = (
  label: string,
  buffer: (held: PagedShadowThrottleState, now: 0 | 1) => GPUBuffer,
) =>
  kernelGroup(
    label,
    (held) => held.pipelines.clear,
    (held, _res, now) => [buffer(held, now)],
  )
const clearThrottleGroup = clearGroup('clearThrottle', (held, now) => held.throttle[now])
const clearFeedbackGroup = clearGroup('clearFeedback', (held, now) => held.feedback[now])

/** Zeroes the words of a buffer of this frame's pair with the clear kernel, bound by `group`. */
function clearWords(
  pass: GPUComputePassEncoder,
  frame: PagedShadowFrame,
  held: PagedShadowThrottleState,
  set: PagedShadowPerFrameSet<GPUBindGroup>,
  group: typeof clearThrottleGroup,
  words: number,
) {
  pass.setPipeline(held.pipelines.clear)
  pass.setBindGroup(0, pagedShadowPerFrameSet(set, frame.pagedShadow.res, group, held))
  pass.dispatchWorkgroups(Math.max(1, ceilDiv(words, WORKGROUP_THREADS)))
}

/**
 * The throttle's steps into `pass`, between the marking's page rects and its table clears: the throttle buffer of this frame zeroed; where the
 * previous frame's buffers are there to read (the first, one after a frame that kept nothing or did not throttle, have none), the two kernels,
 * process then update, the previous frame's counts carried to this frame's ids (`nextMaps` names where each previous id went), then the
 * intensities fitted and added to the projection data's bias; then the feedback of this frame zeroed, for the raster to count in. The
 * projection data is marked written on the GPU: the next upload of this buffer sends it whole.
 */
export function encodePagedShadowThrottle(pass: GPUComputePassEncoder, frame: PagedShadowFrame) {
  const { pagedShadow, plan, throttle: held } = frame
  if (!held) return
  const { res } = pagedShadow
  held.active = true
  const throttleWords = pagedShadowThrottleWords(held.mapSlots)
  clearWords(pass, frame, held, held.groups.clearThrottle, clearThrottleGroup, throttleWords)
  // Counting the clusters alone (`pagedShadowCountsClusters`) leaves the biases as they are.
  const { shadows } = pagedShadow.state.maps
  const countsOnly = pagedShadowCountsClusters(frame.rt, shadows) && !pagedShadowThrottled(shadows)
  if (held.prevKept && !countsOnly) {
    writeParameters(frame, held)
    // Every previous id is a thread; thread 0 also writes the totals, so one workgroup at least.
    pass.setPipeline(held.pipelines.process)
    pass.setBindGroup(
      0,
      pagedShadowPerFrameSet(held.groups.process, res, processGroup, held, res.nextMaps),
    )
    pass.dispatchWorkgroups(Math.max(1, ceilDiv(plan.nextMapCount, WORKGROUP_THREADS)))
    pass.setPipeline(held.pipelines.update)
    pass.setBindGroup(
      0,
      pagedShadowPerFrameSet(held.groups.update, res, updateGroup, held, res.nextMaps),
    )
    pass.dispatchWorkgroups(Math.max(1, ceilDiv(plan.projectionCount, WORKGROUP_THREADS)))
    const written = (plan.projectionCount * PAGED_SHADOW_PROJECTION_RECORD_BYTES) / 4
    markWrittenOnGpu(res.current.projectionData, written)
  }
  clearWords(pass, frame, held, held.groups.clearFeedback, clearFeedbackGroup, held.feedbackWords)
}
