// THE TRACED REFLECTIONS' RELEASE (`PassSlotCode.release`): what the trace holds of a session given
// back, every view's, retired with the image that may still name it — the module's stop
// (`Engine.releasePassSlot`), and the session's close once its views let theirs go
// (`releaseSlotsHeld`). What the lighting holds of a view's reflection whatever the trace does — the
// view, its target, lit image, front layer and closures' sides, the opaque surface's resolved
// pixels, the trace's records — stays; the kernels on the session's handle of the device stay with
// it (`vis.reflectionPipelines`), found made by the next image that traces.
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView, type WebgpuView } from '../../frame/backend/state/view.ts'
import { releaseTracedTranslucency } from './translucency/stage.ts'
import { forgetRefusedKernels } from './reflectionStages.ts'

/** The trace's own state of the view of `gpu` given back: its grids — the tile lists, the rays, the
 *  history and the hit lighting's state —, retired on `device`, and the groups its kernels made over
 *  them forgotten, the next image that traces making both again; the see-through surfaces' images
 *  and parameters retired. Whether it held any. */
function releaseView(device: GPUDevice | undefined, gpu: WebgpuView['gpu']) {
  const traced = gpu.reflection?.traced
  let held = false
  if (traced) {
    held = traced.releaseGrids((grids) => retireOrDestroy(device, grids))
    traced.trace.groups = traced.trace.hardware.groups = undefined
  }
  return releaseTracedTranslucency(gpu) || held
}

/** The traced reflections' stop: all the session `rt` holds of the trace given back, each view's —
 *  the drawn one, the main one and those drawn beside it (`releaseEveryView`) —, each retired with
 *  the image that may still name it, and the refusals of its kernels forgotten: the start asks them
 *  again (`forgetRefusedKernels`). Whether it held any: the image after is then drawn again. */
export function releaseReflections(rt: WebgpuPagesRuntime) {
  forgetRefusedKernels(rt.vis)
  return releaseEveryView(rt, (share) => releaseView(rt.gpu.device, share as WebgpuView['gpu']))
}
