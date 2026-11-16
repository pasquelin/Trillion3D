// THE BOUNCE'S RELEASE (`PassSlotCode.release`): what the light that bounces holds of a session given
// back, every view's, retired with the image that may still name it — the module's stop
// (`Engine.releasePassSlot`), and the session's close once its views let theirs go
// (`releaseSlotsHeld`). What `bounce: false` keeps — the probes and their radiance cache, the
// irradiance field's and the translucency volume's own caches, the screen probes' kernels and the
// field's occlusion, the meshes' grid the probes culled (kept where the reflections' meshes' stage
// culls through it: the store's still, for them), the stand-ins their kernels bind — goes too, and the session, whatever it held, wakes for its code
// at the module's next start (`WebgpuBounceState.waking`): the module started, its images draw the module off's until the
// probes are rigged again, converging as after a first rig. What the lighting holds whatever the
// bounce does — the screen probes' store and its settings, the views' words — stays.
import { retireDisposable } from '../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView, type WebgpuView } from '../../frame/backend/state/view.ts'
import { releaseIrradianceField } from '../../lighting/bounce/irradianceFieldHold.ts'
import { releaseTranslucencyCache } from '../../lighting/translucencyGi/cacheHold.ts'
import { disposeTranslucencyGi } from '../../lighting/translucencyGi/frame.ts'
import { releaseReservoirGather } from './reservoirGather/frame.ts'
import { forgetBounceRefusal } from '../../frame/prepare/bounce.ts'
import type { ScreenProbeStore } from '../../lighting/bounce/screen/store.ts'

/** What the view of `gpu` holds of the bounce given back, retired on `device`: its screen probes,
 *  its translucency volume and its reservoirs. Whether it held any. */
function releaseView(device: GPUDevice | undefined, gpu: WebgpuView['gpu']) {
  const screen = gpu.screenProbes
  const volume = !!gpu.translucencyGi
  gpu.screenProbes = undefined
  screen?.dispose()
  disposeTranslucencyGi(gpu, device)
  return releaseReservoirGather(gpu) || !!screen || volume
}

/** What the session's bounce state `bounce` holds on `device` given back, retired: the probes —
 *  and one rig under way, forgotten: its landing keeps nothing (`rig`) —, the irradiance field's
 *  and the translucency volume's own caches, the screen probes' kernels and the field's occlusion.
 *  The holds are let go whole, so the next image that wants one makes it anew; the store's meshes'
 *  grid kept where `gridCulled`. Whether it held any. */
function releaseState(
  device: GPUDevice | undefined,
  bounce: WebgpuPagesRuntime['bounce'],
  gridCulled: boolean,
) {
  const { probes, irradianceField, translucency } = bounce
  const held = !!(probes || bounce.pending || irradianceField || translucency)
  bounce.probes = bounce.pending = bounce.queued = undefined
  bounce.sceneEpoch = -1
  bounce.probesUpdated = 0
  forgetBounceRefusal(bounce)
  retireDisposable(device, probes)
  releaseIrradianceField(bounce, device)
  releaseTranslucencyCache(bounce, device)
  return releaseStore(device, bounce.screen, gridCulled) || held
}

/** What the screen probes' store, which the lighting keeps, holds of the bounce given back: the
 *  probes' kernels, the field's occlusion and the meshes' grid the probes culled the meshes to,
 *  retired (`ScreenProbeStore.release`) — the grid kept where a reflections' meshes' stage culls
 *  through it (`gridCulled`). Whether it held any. */
function releaseStore(
  device: GPUDevice | undefined,
  screen: ScreenProbeStore | undefined,
  gridCulled: boolean,
) {
  if (!screen) return false
  // What the last image counted is of probes given back: none until an image casts them again.
  screen.metrics = undefined
  // The meshes' grid given back retires its own buffers and textures (`viewResources`): the stand-ins
  // alone are answered, the grid held all the same.
  const grid = !gridCulled && !!screen.meshes.grid.view
  const given = screen.release(gridCulled)
  retireDisposable(device, given)
  const held = !!(grid || given || screen.kernels || screen.fieldOcclusion)
  screen.fieldOcclusion?.dispose()
  screen.kernels?.dispose()
  screen.fieldOcclusion = screen.kernels = undefined
  return held
}

/** The bounce's stop: all the session `rt` holds of it given back, each view's — the drawn one, the
 *  main one and those drawn beside it (`releaseEveryView`) — and the session's own, each retired
 *  with the image that may still name it; the session waking for its code at the module's next start.
 *  Whether it held any: the image after is then drawn again. */
export function releaseBounce(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  const grid = rt.bounce.screen?.meshes.grid
  let gridCulled = false
  const views = releaseEveryView(rt, (share) => {
    const gpu = share as WebgpuView['gpu']
    gridCulled ||= !!grid?.view && gpu.reflection?.traced.meshes.grid === grid
    return releaseView(device, gpu)
  })
  rt.bounce.waking = true
  return releaseState(device, rt.bounce, gridCulled) || views
}
