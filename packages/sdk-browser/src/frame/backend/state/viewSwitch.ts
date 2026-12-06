import { tradeCamera, tradeView } from '../../view/viewTrade.ts'
import { retireDisposable } from '../../../gpu/core/frameRetire.ts'
import { releaseTargets } from '../../prepare/targets.ts'
import { disposeFogSeparate } from '../../render/encodeFogSeparate.ts'
import { disposeFogVolume } from '../../render/encodeFogVolume.ts'
import { disposeTranslucentLightVolume } from '../../../lighting/translucency/read.ts'
import { disposeTranslucentBounce } from '../../../lighting/translucentBounce/frame.ts'
import { disposeFogSphere } from '../../render/fogSphereGpu.ts'
import { disposeLightShafts } from '../../../lighting/lightShafts/frame.ts'
import { releaseSlotViews } from '../../slots/run.ts'
import { releaseScreenSpaceTracing } from '../../../lighting/screenSpaceTracing/stage.ts'
import { releaseShadowDenoise } from '../../../lighting/denoise/shadowDenoiseFrame.ts'
import { releaseObjectShadowRead } from '../../../blend/objectShadow/objectShadowSelf.ts'
import type { WebgpuPagesRuntime } from '../runtime.ts'
import { viewKey } from './viewKey.ts'
import { disposeViewStates } from './viewState.ts'
import {
  VIEW_GPU_KEYS,
  VIEW_RUN_KEYS,
  VIEW_TIMING_KEYS,
  VIEW_VIS_KEYS,
  viewGpu,
  type WebgpuView,
} from './view.ts'
import { settleKeyOf } from './pagedShadowSettle.ts'
import { followDrawnDiagnostic } from './viewOverrides.ts'

/**
 * The one place a view is switched: every reader goes through the runtime groups, and they hold
 * `view`'s state once this returns. References are traded, nothing is allocated and the device is
 * asked nothing. Each view keeps its own held-frame witness and Hi-Z pyramid, so drawing one never
 * breaks another's hold; the host lists the last image published are read anew, since they
 * described another view's cut.
 */
export function useWebgpuView(rt: WebgpuPagesRuntime, view: WebgpuView) {
  const { views, run, gpu, vis, setup, timing } = rt,
    from = views.active
  if (from === view) return
  tradeView(run, from.run, view.run, VIEW_RUN_KEYS)
  tradeView(gpu, from.gpu, view.gpu, VIEW_GPU_KEYS)
  tradeView(vis, from.vis, view.vis, VIEW_VIS_KEYS)
  tradeView(timing, from.timing, view.timing, VIEW_TIMING_KEYS)
  // The arrays are traded, never copied: the host's, which its resizes write, stays the main
  // view's, and a resize during a capture is not undone when the main view comes back.
  from.viewport = setup.viewport
  setup.viewport = view.viewport
  views.active = view
  followDrawnDiagnostic(run, from.overrides, view.overrides)
  tradeCamera(run.gate, from, view)
  // The images and frames drawn while a view is aside are other views': its histories and its noise did not follow them (`viewImages`, `viewFrames`, `imagesSinceChange`).
  run.gate.hold.noise.away -= run.images
  run.gate.hold.noise.framesAway -= run.frame
  from.hold = run.gate.useViewHold(view.hold)
  run.gate.hold.noise.away += run.images
  run.gate.hold.noise.framesAway += run.frame
  // Hi-Z dropped while `view` was aside: the pyramid it kept goes too.
  from.hiz = vis.gpuHiz?.swap(view.hiz)
  if (!vis.gpuHiz) view.hiz?.destroy()
  view.hiz = undefined
  run.pendingHeld.cut = run.ranksHeld.cut = -1
}

/** Runs `work` on `arg` with `view` drawn — a late answer of the device lands on the view that
 *  asked for it — then draws again the view that was. A `work` made once, handed what it reads,
 *  costs a frame no closure. */
export function onView<T, A = undefined>(
  rt: WebgpuPagesRuntime,
  view: WebgpuView,
  work: (rt: WebgpuPagesRuntime, arg: A) => T,
  arg?: A,
) {
  const back = rt.views.active
  useWebgpuView(rt, view)
  try {
    return work(rt, arg as A)
  } finally {
    useWebgpuView(rt, back)
  }
}

/** The passes every view makes its image with, released: the temporal pass, the velocity stage,
 *  the exposure, the finishing, the effects, the view probes, the ambient occlusion, the
 *  subsurface scattering, the screen-space traces, the shadow denoiser, the traced lights, the
 *  indirect words, the light grid, the resampled gather, the volumes' holdout, the first-person
 *  self shadow and the traced translucency, what the pass slots' code holds for it (the
 *  density volumes', the hair strands', the sky's clouds), the translucent object shadows'
 *  table its blends read, and the view's fog, translucency and light shafts. `device` is the
 *  session's, on which what an image may still name is retired. */
export function disposeViewPasses(gpu: WebgpuView['gpu'], device: GPUDevice | undefined) {
  // Each retired whole with the bytes it declares — the anti-aliaser its history's —, never
  // destroyed under an image that may still name it; the exposure retires its own buffers.
  const { temporal } = gpu
  retireDisposable(
    device,
    temporal && { bytes: temporal.historyBytes, dispose: () => temporal.dispose() },
  )
  retireDisposable(device, gpu.velocity)
  gpu.exposure?.dispose()
  retireDisposable(device, gpu.finish)
  retireDisposable(device, gpu.effects)
  retireDisposable(device, gpu.postMaterials)
  // The view probes retire their own parts with their bytes on the device they were made on
  // (`ViewProbeView.dispose`): retired whole here too, they would go a second image late.
  gpu.viewProbes?.dispose()
  gpu.temporal = gpu.velocity = gpu.exposure = undefined
  // The view's reading of the subsurface scattering goes with it: CPU values alone.
  gpu.finish = gpu.effects = gpu.postMaterials = gpu.viewProbes = gpu.subsurface = undefined
  // What the commands of this image already encoded may still name is retired, never destroyed at once, on the device each state holds.
  releaseScreenSpaceTracing(gpu)
  // What the pass slots' code holds for the view: the density volumes', the hair strands',
  // the sampled lighting's, the subsurface scattering's, the shadows' (the ray-traced local
  // shadows', the first-person shadow's, the field shadows', the per-object shadows'), the sky's
  // (the view's clouds, its ray-traced sky light).
  releaseSlotViews(gpu)
  // The states the stages keep by view (`viewState`) go, each by its own disposer: the ambient occlusion's among them.
  disposeViewStates(gpu)
  releaseShadowDenoise(gpu)
  // The table of the translucent object shadows its blends read, light profiles and all: a view let go
  // draws no blend again (a parked one keeps it, its return draws from it).
  releaseObjectShadowRead(gpu)
  disposeFogVolume(gpu, device)
  disposeFogSeparate(gpu, device)
  disposeTranslucentLightVolume(gpu, device)
  disposeTranslucentBounce(gpu, device)
  disposeFogSphere(gpu, device)
  disposeLightShafts(gpu)
}

/** Releases the targets of `view`, which is not the main one, its own pyramid, history, effect
 *  chain, cut, timer and canvas, and takes its cut out of what the residency holds; the view drawn
 *  before is drawn again — the main one when it was `view` —, so a capture under way keeps its
 *  own. */
export function releaseWebgpuView(rt: WebgpuPagesRuntime, view: WebgpuView) {
  const back = rt.views.active === view ? rt.views.main : rt.views.active
  useWebgpuView(rt, view)
  releaseTargets(rt)
  useWebgpuView(rt, back)
  view.hiz?.destroy()
  view.hiz = undefined
  disposeViewPasses(view.gpu, rt.gpu.device)
  rt.blendState.expand?.releaseVerdict(viewKey(view.gpu))
  // The depth its guides of the foreground were ordered in (`../../../modules/guides/guidePass.ts`).
  rt.gpu.guides?.releaseView(viewKey(view.gpu))
  // A canvas of its own is withdrawn; the main view's, which a view placed on it presents into,
  // stays.
  if (view.gpu.presenter !== viewGpu(rt, rt.views.main).presenter) view.gpu.presenter?.dispose()
  view.gpu.presenter = undefined
  view.timing.gpuTiming?.dispose()
  view.timing.gpuTiming = undefined
  // Its cut's readback slots go with it (`../../../geometry/dag/aside.ts`).
  view.run.asideCut?.dispose()
  view.run.asideCut = undefined
  // The shadow cache entries it kept under its identity (`WebgpuView.id`; the main view's, '', stay).
  if (view.id) rt.lights.pagedShadow?.state.cache.dropView(view.id)
  // Its own shadow settle (a page view's, a capture's), made at its first read whether a plan ran or
  // not; the main view's, which the engine's views drawn for its image share, stays.
  const settle = settleKeyOf(view)
  if (settle) rt.lights.pagedShadow?.settles.drop(settle)
  rt.services.releaseView(view)
}
