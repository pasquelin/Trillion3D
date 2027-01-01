import { analysisStepMade } from './imageWork.ts'
import { mainWrites } from '../../frame/backend/state/mainWrites.ts'
import { resetHistory } from '../../gpu/core/stampOnSubmit.ts'
import { velocityWpo } from './velocityWpo.ts'
import type { TemporalAntialiasingLevel } from '../../../../sdk-core/src/contracts/compilerAbi.ts'
import { temporalAntialiasingLevel } from '../../../../sdk-core/src/contracts/materialOptions.ts'
import { isTaaLevelOn } from './levels.ts'
import { createTemporalAntialiasing, type TemporalAntialiasing } from './temporalAntialiasing.ts'
import { createVelocity, velocityProgram, type Velocity } from './velocity.ts'
import type { WpoSet } from '../../materials/graph/wpoProgram.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { taaTargetBytes } from './historyTargets.ts'
import { wantedShapeOf } from './historyShape.ts'
import { executionOf } from './waveOps.ts'
import { readTemporalSetting } from '../../../../sdk-core/src/contracts/temporalOptions.ts'
import { track } from '../../lighting/deferred/compileLedger.ts'
import type { FrameSize } from '../../frame/backend/state/renderScale.ts'
import { dropTaaHistory } from './landing.ts'
import { grantCapability } from '../../frame/io/drops.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { isCancelled } from '../../session/engine/common.ts'
import {
  breakHeldFrame,
  mainViewGpu,
  viewGpu,
  type WebgpuView,
} from '../../frame/backend/state/view.ts'
import { taaWanted } from '../../frame/backend/state/gpu.ts'
import { TAA_CAPABILITIES } from './capability.ts'
import { velocityOf } from './velocityFrame.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/**
 * Rig temporal antialiasing after deferred lighting, at the level the host asks
 * (`temporalAntialiasing`). The host can refuse it
 * (`temporalAntialiasing: false` or `'off'`): nothing is then created, and the image stays sampled at
 * the pixel centre. A device that rejects the program leaves the capability unsupported and
 * the image without it — never a false image. A session that may draw below the display
 * (`renderScale`) also compiles the resolves that reconstruct it
 * (`../../frame/backend/state/renderScale.ts`).
 */
export async function prepareTemporalAntialiasing(rt: WebgpuPagesRuntime, device: GPUDevice) {
  rt.gpu.temporalLevel = temporalAntialiasingLevel(rt.context.temporalAntialiasing)
  if (taaWanted(rt.gpu)) await rigMainTemporal(rt, device)
}

/** The main view's pass (`rigViewTemporal`), even when a capture is drawn aside once the program
 *  has compiled: the world's capabilities are granted with it, and a device that refuses it drops
 *  them (`dropTemporalAntialiasing`). */
async function rigMainTemporal(rt: WebgpuPagesRuntime, device: GPUDevice) {
  try {
    if (await rigViewTemporal(rt, rt.views.main, device))
      for (const item of TAA_CAPABILITIES) grantCapability(rt.capabilities, item)
  } catch (error) {
    if (isCancelled(rt.signal)) throw error
    dropTemporalAntialiasing(rt, error)
  }
}

/**
 * Sets the pass of `view` — the main one by default, whose switch is the world's — to `level`
 * during the session, no session reopened. Another level while on keeps the pass, its knobs
 * written into the next image's uniform (`TAA_LEVEL_KNOBS`), and asks that view a frame: held, it
 * draws again, its convergence counted anew (`resourcesSeen`), no other view's; an image that runs the flicker measure
 * after one that did not drops the history itself (`encodeTaaPass`), and so does one whose level
 * asks another history — its size, the frames it keeps, whether it reprojects by the field —, which
 * the image makes again (`historyShapeOf`). Turned on or off, the history is dropped either way. Off, the next image is sampled at the pixel centre, the history's targets are
 * released — no byte of them is kept off — and the program is kept, so that on again is
 * immediate: the targets are made again at the view's size, the first image a cut. On in a session
 * opened without it, the program is rigged in the background and the images stay unjittered until
 * it is ready. The capability says which the image is. The frame's own targets follow
 * (`../../frame/backend/state/renderScale.ts`): off, the images are drawn at the render scale's
 * maximum, which nothing rebuilds below and the composition upscales; a switch remakes the targets
 * only where that changes their size. A write on the main view is counted, its level held or not (`mainWrites`).
 */
export function setWebgpuTemporalAntialiasing(
  rt: WebgpuPagesRuntime,
  level: TemporalAntialiasingLevel,
  view: WebgpuView = rt.views.main,
) {
  const { capabilities } = rt,
    // A capture drawn aside meanwhile holds none: the pass is the view's, wherever it is held.
    gpu = viewGpu(rt, view),
    { temporal } = gpu,
    was = gpu.temporalLevel,
    on = isTaaLevelOn(level)
  if (view === rt.views.main) mainWrites(rt).temporal++
  if (was === level) return
  gpu.temporalLevel = level
  if (isTaaLevelOn(was) && on) {
    // Another level may ask another history: made now, the programs it needs asked before the next image.
    joinTargets(rt, gpu)
    // Its convergence counted anew as after a change of what it binds (`resourcesSeen`).
    if (temporal) {
      // An image in flight drew under the level before: its stamp, on the state or its ring, would
      // put its resources back.
      resetHistory(temporal.frame, { resourcesSeen: -1 })
    }
    return passChanged(rt, view, CAUSE.taaLevel)
  }
  dropTaaHistory(temporal?.frame)
  if (temporal) {
    if (on) joinTargets(rt, gpu)
    else releaseHistory(gpu)
  }
  if (view !== rt.views.main) {
    // A view beside the main one rigs a pass of its own the first time it is turned on.
    if (on && !temporal)
      void rigViewTemporal(rt, view).catch(
        (error: unknown) =>
          isCancelled(rt.signal) ||
          rt.diag.diagnosticFailure('temporal-antialiasing-unavailable', error),
      )
  } else if (on && temporal) {
    for (const item of TAA_CAPABILITIES) grantCapability(capabilities, item)
  } else if (on && rt.gpu.device) {
    void rigMainTemporal(rt, rt.gpu.device).catch(() => {})
  } else if (!on) {
    for (const item of TAA_CAPABILITIES)
      if (!capabilities.unsupported.includes(item)) capabilities.unsupported.push(item)
  }
  passChanged(rt, view, CAUSE.taaLevel, true)
}

/** A view's own pass changed — rigged, set to another level, turned on or off —: that view alone
 *  draws again, its hold broken, never a view beside it — no view reads another's pass. The main
 *  view's turned on or off (`switched`) moves what every view reads: the frame's render scale and
 *  the world's capabilities follow its switch. */
function passChanged(rt: WebgpuPagesRuntime, view: WebgpuView, cause: number, switched = false) {
  if (switched && view === rt.views.main) rt.run.gate.resourcesChanged(cause)
  else breakHeldFrame(rt, view, cause)
}

/** A view's velocity stage and temporal pass made aside over other offsets (`temporalAside`), and
 *  the stage and the pass they replace. */
type ViewAside = {
  view: WebgpuView
  replaced: Velocity
  held: TemporalAntialiasing | undefined
  velocity: Velocity
  temporal: TemporalAntialiasing | undefined
}

/** `velocity` and `temporal`, made aside or replaced, retired with the image that may still bind
 *  them (`retire`). */
function retireTemporal(
  device: GPUDevice,
  velocity: Velocity,
  temporal: TemporalAntialiasing | undefined,
) {
  retire(device, {
    destroy() {
      temporal?.dispose()
      velocity.dispose()
    },
  })
}

/**
 * The velocity stage — and the temporal pass that reads it, where the view holds one — of every
 * view whose stage was made over other offsets than `offsets`, made aside: a set of graph outputs
 * whose offsets moved is made beside the one in place (`../../frame/prepare/lateGraphs.ts`), whose
 * programs place the vertices of a pixel's triangle by the offsets they were made with. The views
 * draw with the stage and the pass in place meanwhile. `swap` puts them in place once the set is:
 * the old go with their history, retired, the new pass's history starting again. A view whose stage
 * or pass changed meanwhile — rigged, turned off — has the one made for it retired, and its own let
 * go to be made over the set in place (`dropViewTemporal`); a view removed, the one made for it
 * retired. `drop` retires them all, the set dropped. The stage's programs over `offsets` that the
 * frame entry asks once the set is in place (`askVelocity`, `askStrandsVelocity`) are compiled
 * meanwhile, none asked (`stagePrograms`): the swap holds no frame.
 */
export async function temporalAside(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  offsets: WpoSet['programs'],
  reach: StageReach,
) {
  const made: ViewAside[] = []
  const drop = () => {
    for (const aside of made) retireTemporal(device, aside.velocity, aside.temporal)
    made.length = 0
  }
  try {
    const wpo = velocityWpo(offsets)
    for (const view of [rt.views.main, ...rt.views.persistent]) {
      const { velocity: replaced, temporal: held } = viewGpu(rt, view)
      if (!replaced || replaced.wpo.programs === offsets) continue
      const velocity = createVelocity(device, wpo)
      made.push({ view, replaced, held, velocity, temporal: undefined })
    }
    // Every view's pass made together, not view after view; one that fails leaves those that landed to `drop`.
    const execution = executionOf(rt, device),
      packed = readTemporalSetting(rt, 'temporalHistoryPacked')
    const passes = await Promise.allSettled(
      made.map(({ held, velocity }) =>
        held ? createTemporalAntialiasing(device, velocity, execution, packed) : undefined,
      ),
    )
    let failed: PromiseRejectedResult | undefined
    for (let at = 0; at < passes.length; at++) {
      const pass = passes[at]!
      if (pass.status === 'fulfilled') made[at]!.temporal = pass.value
      else failed ??= pass
    }
    if (failed) throw failed.reason
    if (made.length) await Promise.allSettled(stagePrograms(device, wpo, reach))
  } catch (error) {
    drop()
    throw error
  }
  return { drop, swap: () => swapTemporal(rt, device, made) }
}

/** What the velocity stage's programs are compiled for beside the flat one and the thin water's
 *  patch: the images that draw displaced surfaces, where the image may tessellate (`displaced`), and
 *  the strands' patch, where it may draw strands (`strands`), and the water's over
 *  its tiles, where an image may dispatch it (`water`). */
export type StageReach = {
  readonly displaced: boolean
  readonly strands: boolean
  readonly water: boolean
}

/** The compiles of the velocity stage's programs over `wpo` (`velocityProgram`) that `reach` takes,
 *  each started off the frame, none asked. */
function stagePrograms(device: GPUDevice, wpo: WpoSet, reach: StageReach) {
  const programs = velocityProgram(device, wpo)
  const stages = [programs.flat, programs.water]
  if (reach.displaced) stages.push(programs.displaced)
  if (reach.water) stages.push(programs.waterTiles())
  if (reach.strands) {
    const hair = programs.hair()
    stages.push(hair.closest, hair.average, hair.max)
  }
  return stages.map((stage) => stage.prepare())
}

/** The stages and passes made aside (`temporalAside`) put in place, each where its view is still
 *  drawn and holds the stage and the pass they replace; the others retired. */
function swapTemporal(rt: WebgpuPagesRuntime, device: GPUDevice, made: readonly ViewAside[]) {
  const views = [rt.views.main, ...rt.views.persistent]
  for (const { view, replaced, held, velocity, temporal } of made) {
    const gpu = viewGpu(rt, view)
    if (!views.includes(view) || gpu.velocity !== replaced || gpu.temporal !== held) {
      retireTemporal(device, velocity, temporal)
      if (views.includes(view)) dropViewTemporal(rt, device, view)
      continue
    }
    releaseHistory(gpu)
    retireTemporal(device, replaced, held)
    gpu.velocity = velocity
    gpu.temporal = temporal
    if (!temporal) continue
    joinTargets(rt, gpu)
    passChanged(rt, view, CAUSE.taaRigged)
  }
}

/** `view`'s stage and pass, which changed while a set was made aside over other offsets, let go:
 *  the stage is made again over the set in place by the next image that reads it (`followVelocity`),
 *  and the pass rigged again over it where the view held one (`rigViewTemporal`). */
function dropViewTemporal(rt: WebgpuPagesRuntime, device: GPUDevice, view: WebgpuView) {
  const gpu = viewGpu(rt, view),
    { velocity, temporal } = gpu
  if (!velocity || velocity.wpo.programs === rt.vis.rasters.offsets) return
  releaseHistory(gpu)
  retireTemporal(device, velocity, temporal)
  gpu.velocity = gpu.temporal = undefined
  if (temporal)
    void rigViewTemporal(rt, view, device).catch(
      (error: unknown) =>
        isCancelled(rt.signal) ||
        rt.diag.diagnosticFailure('temporal-antialiasing-unavailable', error),
    )
}

/** The history joins the view's targets as they stand, a capture drawn aside meanwhile or not, made
 *  as the level and the settings ask (`historyShapeOf`): one that is another history than the one
 *  held — a level of another size — replaces it, its history dropped, the bytes the targets count
 *  following; unallocated, `makeTargets` counts it. The programs the history needs are asked here,
 *  off the frame. */
function joinTargets(rt: WebgpuPagesRuntime, gpu: WebgpuView['gpu']) {
  const { temporal } = gpu
  if (!temporal || !gpu.hdrTexture) return
  const shape = wantedShapeOf(rt, temporal, gpu.temporalLevel, ...gpu.displaySize)
  const before = temporal.historyBytes
  const step = analysisStepMade(rt, temporal, gpu.temporalLevel)
  if (!temporal.resize(shape, ...gpu.allocatedSize, step)) return
  dropTaaHistory(temporal.frame)
  gpu.targetBytes += temporal.historyBytes - before
}

/** The history leaves the view's targets, its bytes with it; the pass and its programs stay. */
function releaseHistory(gpu: WebgpuView['gpu']) {
  const { temporal } = gpu
  if (!temporal) return
  gpu.targetBytes = Math.max(0, gpu.targetBytes - temporal.historyBytes)
  temporal.release()
}

/** `view`'s own pass and history, when it accumulates — the main view's, a persistent view's
 *  (`../../frame/backend/state/persistentView.ts`), or a capture's own when `aside`
 *  (`../../frame/io/captureAside.ts`, its history the capture's alone, released with its view) —:
 *  never another view's history. The history joins the view's targets as they stand. Whether the
 *  pass was kept. */
export async function rigViewTemporal(
  rt: WebgpuPagesRuntime,
  view: WebgpuView,
  device = rt.gpu.device,
  aside = false,
) {
  const wanted = viewGpu(rt, view)
  if (!device || !taaWanted(wanted) || wanted.temporal) return false
  // The velocity stage the pass reads its vectors and its last image from, the view's own.
  const temporal = await createTemporalAntialiasing(
    device,
    velocityOf(wanted, device, velocityWpo(rt.vis.rasters.offsets)),
    executionOf(rt, device),
    readTemporalSetting(rt, 'temporalHistoryPacked'),
  )
  const gpu = viewGpu(rt, view)
  // Switched off, rigged, removed or closed while the program compiled: not kept.
  const removed = !aside && view !== rt.views.main && !rt.views.persistent.includes(view)
  if (!taaWanted(gpu) || gpu.temporal || removed || isCancelled(rt.signal)) {
    temporal.dispose()
    return false
  }
  gpu.temporal = temporal
  joinTargets(rt, gpu)
  // The view's own image alone changes, its convergence counted anew by its new pass (`hasHistory`).
  // A capture breaks its own as its accumulation starts (`startCaptureAccumulation`).
  if (!aside) passChanged(rt, view, CAUSE.taaRigged)
  return true
}

/** Views whose pass is being made again for the history formats the setting asks. */
const remaking = new WeakSet<object>()

/**
 * The pass of every view that holds `temporal` made again in the history formats
 * `temporalHistoryPacked` asks now (its programs and targets are made for one set of formats): the
 * old pass goes with its history, which starts again, while the frames wait for the new.
 */
export function remakeTemporalFormats(rt: WebgpuPagesRuntime, temporal: object) {
  const device = rt.gpu.device
  if (!device || remaking.has(temporal)) return
  remaking.add(temporal)
  const views = [rt.views.main, ...rt.views.persistent].filter(
    (view) => viewGpu(rt, view).temporal === temporal,
  )
  const remake = (async () => {
    // Not within the image that asked: its encoding still holds the old pass.
    await Promise.resolve()
    for (const view of views) {
      const gpu = viewGpu(rt, view)
      releaseHistory(gpu)
      gpu.temporal?.dispose()
      gpu.temporal = undefined
      await rigViewTemporal(rt, view, device)
    }
  })()
    .catch((error: unknown) => {
      if (!isCancelled(rt.signal)) dropTemporalAntialiasing(rt, error)
    })
    .finally(() => remaking.delete(temporal))
  track(device, remake, true, 'temporal antialiasing remake')
}

/** The pass leaves the session: capabilities dropped, cause named, image without the pass. */
function dropTemporalAntialiasing(rt: WebgpuPagesRuntime, error: unknown) {
  const main = mainViewGpu(rt)
  main.temporal?.dispose()
  main.temporal = undefined
  appendAll(rt.capabilities.unsupported, TAA_CAPABILITIES)
  rt.diag.diagnosticFailure('temporal-antialiasing-unavailable', error)
}

/**
 * History targets for the display size of `size`, at the level's percent of it, the analysis and
 * spatial anti-aliaser's for its render size, and their bytes (`taaTargetBytes`). They follow resolution
 * like the other targets: no budget makes them leave; switched off, they are not made
 * (`setWebgpuTemporalAntialiasing` makes them when it is on again). A capture drawn aside holds a
 * pass of its own only while it accumulates (`startCaptureAccumulation`): its targets are funded and
 * made with that history like any view's, and none otherwise; the main view's history stays whole
 * for the frame that follows the restore. `aside`: targets made beside those in
 * place (`targetsAside.ts`), which the frames still draw into: counted, not made — the swap that
 * puts them in place makes them (`swapAsideTargets`).
 */
export function ensureTaaTargets(rt: WebgpuPagesRuntime, size: FrameSize, aside = false) {
  const temporal = rt.gpu.temporal
  if (!temporal || !taaWanted(rt.gpu)) return 0
  const { width, height, renderWidth, renderHeight } = size
  const shape = wantedShapeOf(rt, temporal, rt.gpu.temporalLevel, width, height)
  const step = analysisStepMade(rt, temporal, rt.gpu.temporalLevel)
  if (!aside && temporal.resize(shape, renderWidth, renderHeight, step))
    dropTaaHistory(rt.gpu.temporal?.frame)
  return taaTargetBytes(size, shape, step)
}
