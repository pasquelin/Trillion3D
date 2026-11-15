/**
 * THE DIFF OF THE INSTANCES' BOXES ENCODED (`castDiffWgsl.ts`): each frame a light casts and a
 * placement may have changed, one thread a placement compares its world box and its word with the
 * ones it was seen with, and appends the boxes whose pages the shadow maps must draw again to the
 * shadow changes (`castChanges.ts`), which the invalidation then reads
 * (`../vsm/invalidation/castInvalidation.ts`). The reference collects the instances that moved,
 * appeared or left from the scene's updates and invalidates each by its previous and its new bounds;
 * the placements' worlds here move on the GPU too (a parent composing them), so the comparison is the
 * GPU's, against the boxes the roots pass derives (`../../../placement/roots/rootBoxes.ts`).
 *
 * It runs when the event the reference follows may have happened — a placement's world was written
 * (the roots pass wrote boxes), a placement's word was written, the roots grew — and never otherwise:
 * a still scene pays no thread. It walks the placements those writers listed (`castDiffList.ts`), as
 * the reference walks the instances its updates name: one mover costs its own threads, never one a
 * placement. What it followed is remembered when it is encoded, so a frame that never encodes it
 * leaves the next one to.
 */
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import type { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { autoKernel } from '../../../gpu/core/computeStages.ts'
import {
  composeGroup,
  forgetGroup,
  heldGroup,
  type HeldGroup,
} from '../../../gpu/bind/bindIdentity.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'
import { dispatchRows, WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { VSM_PASS_PREFIX } from '../../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { VSM_DEFAULT_SHADOWS } from '../vsm/mapSettings.ts'
import type { ShadowMobility } from './mobility.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import {
  castStateMadeAnew,
  createCastChanges,
  ensureCastState,
  reserveCasts,
  type CastChanges,
} from './castChanges.ts'
import {
  CAST_DIFF_ENTRY,
  CAST_DIFF_PARAMS_BYTES,
  CAST_DIFF_WGSL,
  CAST_INSTANCE_STATE_ENTRY,
} from './castDiffWgsl.ts'
import { uploadRootWords } from './rootWords.ts'
import { sizedBuffer } from '../../../gpu/core/sizedBuffer.ts'
import { passParams, writePassParams } from '../../../gpu/core/passParams.ts'
import { sendWords } from '../../../placement/roots/rootListPass.ts'
import { askCasts, castsWalked, takeCastWalk, walkSubmitted } from './castDiffList.ts'
import { commitOnSubmit } from '../../../gpu/core/frameRetire.ts'

const LABEL = `${VSM_PASS_PREFIX}castDiff`
const DIFF_PASS: GPUComputePassDescriptor = { label: LABEL }
/** The bindings of the walk's parameters, of the diff's own and of the list it walks (`castDiffWgsl.ts`). */
const WALK_BINDING = 0,
  DIFF_BINDING = 7,
  RANKS_BINDING = 8
/** The list a walk of every placement binds: none of it is read. */
const NO_RANKS = new Int32Array(0)

/** The kernels, once a device, compiled off the thread: the diff, and the instances' state per view. */
const kernel = autoKernel(LABEL, CAST_DIFF_WGSL, CAST_DIFF_ENTRY)
const stateKernel = autoKernel(`${LABEL}.state`, CAST_DIFF_WGSL, CAST_INSTANCE_STATE_ENTRY)

/** The kernels as stages of the frame's chain (`framePipelines`): the diff writes the list the stale
 *  reads and the memory the next diff compares with, so a frame plans no shadow while one compiles —
 *  a frame drawn without its diff caches pages whose poses no memory holds, and nothing ever stales
 *  them. */
export const castDiffStages = (device: GPUDevice) => [kernel(device), stateKernel(device)]

/** The kernels compiled off the thread before the first lit frame, with the other shadow pipelines
 *  (`prepareVsmPipelines`): no frame compiles them. */
export const prepareCastDiff = (device: GPUDevice) =>
  Promise.all([kernel(device).prepare(), stateKernel(device).prepare()]).then(() => undefined)

/** What a frame's diff is asked with: the placements it runs over, and whether it only remembers
 *  them (the memory was made anew: no placement was seen, none is named). */
export interface CastDiffAsk {
  roots: number
  quiet: boolean
  /** Whether the diff of the boxes runs: something may have changed. */
  diff: boolean
  /** Whether the instances' state per view runs: a word was written, the placements or the views
   *  changed, or the transitions of the last run are still to clear (they last one frame). */
  state: boolean
  /** The views drawn: the bits of the state a placement holds. */
  views: number
}

/** The diff of `casts` on one device: its parameters, its group over the buffers it names, those
 *  buffers, and what the submit of a walk's command buffer tells — its state run counted, the
 *  arrivals it carried from `mobility` told. */
function createCastDiffGpu(device: GPUDevice, casts: CastChanges, mobility: ShadowMobility) {
  const params = device.createBuffer({
    label: `${LABEL}.params`,
    size: CAST_DIFF_PARAMS_BYTES,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const named: GPUBufferBinding[] = Array.from({ length: 9 }, () => ({ buffer: params })),
    held = heldGroup(),
    heldState = heldGroup()
  held.identity.entries[0] = sequentialEntries(named)
  heldState.identity.entries[0] = sequentialEntries(named)
  return {
    device,
    params,
    named,
    held,
    heldState,
    words: new Uint32Array(CAST_DIFF_PARAMS_BYTES / 4),
    /** The arrivals the state per view reads (a bit a placement), grown with the bits set. */
    arrivals: undefined as GPUBuffer | undefined,
    /** The walk's parameters and the placements it lists (`castDiffList.ts`). */
    walk: passParams(`${LABEL}.walk`),
    ranks: undefined as GPUBuffer | undefined,
    submitted: () => {
      if (walkSubmitted(casts)) mobility.clearArrivals()
    },
  }
}
type CastDiffGpu = ReturnType<typeof createCastDiffGpu>
const gpus = new WeakMap<CastChanges, CastDiffGpu>()

/** Frees what the diff of `casts` holds on its device, with the session. */
export function releaseCastDiff(casts: CastChanges | undefined) {
  const gpu = casts && gpus.get(casts)
  if (!casts || !gpu) return
  destroyCastDiffGpu(gpu)
  gpus.delete(casts)
}

/** The roots' tables the diff of `casts` named, replaced (`../../../placement/roots/rootWorlds.ts`,
 *  `letReadersGo`): its groups let go, and its entries named back at its own parameters, each named
 *  again at its next run (`stageCastDiff`), which makes its groups again over the new tables. The
 *  diff runs only once something moved: kept, they reached the old tables, destroyed after the
 *  frame's submit, for as long as nothing did (a compaction moves no root). */
export function letCastDiffTablesGo(casts: CastChanges) {
  const gpu = gpus.get(casts)
  if (!gpu) return
  forgetGroup(gpu.held)
  forgetGroup(gpu.heldState)
  for (const binding of gpu.named) binding.buffer = gpu.params
}

/** The buffers the diff made on its device. */
function destroyCastDiffGpu(gpu: CastDiffGpu) {
  for (const buffer of [gpu.params, gpu.arrivals, gpu.walk.buffer, gpu.ranks]) buffer?.destroy()
}

/**
 * What the shadows follow of the placements this frame, on the CPU, before the plan reads whether
 * anything changed: the placements that settled turn static (`shadowCacheFramesStaticThreshold`, the
 * frames without an invalidation), their words and the others' are written, the diff's
 * memory made and grown with the roots, and room asked for the records the diff may append. The ask
 * the frame's diff is encoded with (`encodeCastDiff`), none when nothing can have changed: the
 * roots pass wrote no world since the last diff, no word was written, the roots are the same.
 */
export function followRoots(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  shadows: ShadowValues = VSM_DEFAULT_SHADOWS,
): CastDiffAsk | null {
  const { lights, rootWorlds } = rt
  lights.mobility.settle(shadows.shadowCacheFramesStaticThreshold)
  const wrote = uploadRootWords(rt, device)
  const roots = rootWorlds?.held ?? 0
  if (!roots || !rootWorlds?.boxes || !lights.rootWords) return null
  const casts = (lights.casts ??= createCastChanges(device))
  const fresh = ensureCastState(casts, device, roots)
  if (fresh) castStateMadeAnew(lights)
  // The event the reference follows, a primitive's transform updated: a world written since the diff
  // last ran — a host move, a parent's composition — has the roots pass derive boxes; a word written,
  // or roots grown, is the other event. The state per view changes with the words (the deforming
  // flag), and starts to track a view or a placement at its first run: it runs then, and once more to
  // clear the transitions it set.
  const views = lights.vsm?.state.cache.viewCount ?? 1
  const diff = askCasts(casts, fresh, wrote, roots, rt.rootBoxes?.written ?? 0, views)
  // Every placement may append its two boxes; one whose state turned to dynamic, a box more.
  if (!fresh) reserveCasts(casts, device, (diff ? 3 : 1) * roots, roots)
  return { roots, quiet: fresh, diff, state: casts.stateOwed > 0, views }
}

/** The buffer of the arrivals the state per view reads (a bit a placement), made or grown to hold
 *  the words of the bits set, and written with the words that changed alone (`sendArrivals`): never a
 *  write a placement, never the array whole. A frame with none sends none: the kernel reads the
 *  buffer only when the parameters say there are some (`CastDiffParams.arrivals`). */
function arrivalsBuffer(gpu: CastDiffGpu, mobility: ShadowMobility, some: boolean) {
  const held = gpu.arrivals
  const buffer = (gpu.arrivals = sizedBuffer(
    gpu.device,
    held,
    Math.max(16, mobility.arrivals.byteLength),
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    `${LABEL}.arrivals`,
  ))
  // A buffer made anew holds none of them.
  if (some)
    mobility.sendArrivals(buffer !== held, (first, words) =>
      gpu.device.queue.writeBuffer(buffer, first * 4, words),
    )
  return buffer
}

/** The diff's GPU state for `device`, its parameters written, the walk of `ranks` sent — every
 *  placement for none — and the buffers it reads named, the arrivals sent carried by the image when
 *  it runs the state (`carryArrivals`): the threads the walk takes. */
function stageCastDiff(
  device: GPUDevice,
  lights: WebgpuPagesRuntime['lights'],
  casts: NonNullable<WebgpuPagesRuntime['lights']['casts']>,
  ask: CastDiffAsk,
  {
    boxes,
    words,
    state,
    worlds,
  }: { boxes: GPUBuffer; words: GPUBuffer; state: GPUBuffer; worlds: GPUBuffer },
  ranks: Int32Array<ArrayBuffer> | undefined,
) {
  const { mobility } = lights
  let gpu = gpus.get(casts)
  if (gpu?.device !== device) {
    if (gpu) destroyCastDiffGpu(gpu)
    gpus.set(casts, (gpu = createCastDiffGpu(device, casts, mobility)))
  }
  // The placements that arrived, one array the state per view reads; the buffer is bound whatever.
  // Told once the image is submitted: one dropped leaves them to the next.
  const arrived = mobility.hasArrivals()
  const arrivals = arrivalsBuffer(gpu, mobility, arrived)
  if (ask.state) mobility.carryArrivals()
  gpu.words[0] = ask.quiet ? 1 : 0
  gpu.words[1] = ask.views
  gpu.words[2] = arrived ? 1 : 0
  device.queue.writeBuffer(gpu.params, 0, gpu.words)
  const listed = ranks ? ranks.length : ask.roots
  gpu.ranks = sendWords(device, gpu.ranks, ranks ?? NO_RANKS, ranks ? listed : 0, `${LABEL}.ranks`)
  writePassParams(device, gpu.walk, ask.roots, listed, ranks ? 0 : 1)
  const { named } = gpu
  named[WALK_BINDING].buffer = gpu.walk.buffer!
  named[1].buffer = boxes
  named[2].buffer = words
  named[3].buffer = state
  named[4].buffer = casts.buffer
  named[5].buffer = worlds
  named[6].buffer = arrivals
  named[DIFF_BINDING].buffer = gpu.params
  named[RANKS_BINDING].buffer = gpu.ranks
  return { gpu, listed }
}

/** `pipeline` over `held`'s group into `pass`, `groups` workgroups of the walk. */
function dispatchWalk(
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  held: HeldGroup,
  pipeline: GPUComputePipeline,
  groups: number,
) {
  composeGroup(device, held, pipeline)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, held.group!)
  dispatchRows(pass, groups)
}

/** The diff over the placements the frame lists (`takeCastWalk`), into `steps`, a run of `encoder`:
 *  its parameters written, its group over the boxes the roots pass derived, the words, its memory
 *  and the list; the walk, its state run and the arrivals it carries pending until `encoder` is
 *  submitted, a dropped one leaving them to the next. Nothing while its kernel compiles:
 *  the memory and the lists are then left as they are, and the next diff names what changed
 *  meanwhile. */
export function encodeCastDiff(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  steps: ComputeRun,
  ask: CastDiffAsk,
  encoder: GPUCommandEncoder,
) {
  const { lights, rootWorlds } = rt,
    casts = lights.casts
  const boxes = rootWorlds?.boxes,
    worlds = rootWorlds?.worlds,
    words = lights.rootWords,
    state = casts?.state
  if (!casts || !boxes || !worlds || !words || !state) return
  // A still scene runs neither kernel: no pass, no upload.
  if (!ask.diff && !ask.state) return
  const compiled = kernel(device),
    stated = stateKernel(device)
  const pipeline = compiled.get(),
    statePipeline = stated.get()
  // The memory stays as it was while the kernels compile: the next diff compares against it.
  if (!pipeline || !statePipeline) {
    void Promise.all([compiled.prepare(), stated.prepare()]).catch(() => {})
    return
  }
  const ranks = takeCastWalk(casts, rt.rootBoxes?.derived, ask, lights.mobility.markArrivals)
  const { gpu, listed } = stageCastDiff(
    device,
    lights,
    casts,
    ask,
    { boxes, words, state, worlds },
    ranks,
  )
  // A walk that lists no placement runs no thread: neither kernel has one to change.
  if (listed) {
    const pass = steps.pass(DIFF_PASS)
    const groups = ceilDiv(listed, WORKGROUP_THREADS)
    if (ask.diff) dispatchWalk(device, pass, gpu.held, pipeline, groups)
    // The state after the diff: it reads the words the diff remembers, not its results.
    if (ask.state) dispatchWalk(device, pass, gpu.heldState, statePipeline, groups)
  }
  castsWalked(casts, ask, rt.rootBoxes?.written ?? 0)
  commitOnSubmit(encoder, gpu.submitted)
}
