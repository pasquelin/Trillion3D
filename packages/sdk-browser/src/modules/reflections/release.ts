// THE TRACED REFLECTIONS' RELEASE (`PassSlotCode.release`): what the trace holds of a session given
// back, every view's, retired with the image that may still name it — the module's stop
// (`Engine.releasePassSlot`), and the session's close once its views let theirs go
// (`releaseSlotsHeld`). What the lighting holds of a view's reflection whatever the trace does — the
// view, its target, lit image, front layer and closures' sides but for their grids, the opaque
// surface's resolved pixels, the trace's records — stays; the kernels on the session's handle of
// the device stay with it (`vis.reflectionPipelines`), found made by the next image that traces.
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { releaseEveryView, type WebgpuView } from '../../frame/backend/state/view.ts'
import { releaseTracedTranslucency } from './translucency/stage.ts'
import { forgetRefusedKernels } from './reflectionStages.ts'
import { releaseRadianceCacheStage } from './radianceCache/stage.ts'
import { bounceRuns } from '../bounce/world/engine.ts'
import type { ScreenProbeStore } from '../../lighting/bounce/screen/store.ts'

/** What the trace holds of the view of `gpu` given back, each retired on `device`: the grids of its
 *  surfaces — the opaque one's, each closure's past the first and the front layer's past a texel,
 *  their tile lists, rays, history and hit lighting's state —, the meshes' grid its fields stage made
 *  of its own, or the screen probes' store's it culled through once the bounce is off (`lent`: the
 *  bounce's stop kept it for the reflections, and none else gives it back), and the see-through
 *  surfaces' images and parameters; the groups its kernels and the radiance cache made over them
 *  forgotten (`releaseRadianceCacheStage`), the next image that traces making all again. Whether
 *  it held any. */
function releaseView(
  device: GPUDevice | undefined,
  gpu: WebgpuView['gpu'],
  lent: ScreenProbeStore | undefined,
) {
  const reflection = gpu.reflection
  if (!reflection) return releaseTracedTranslucency(gpu)
  const { traced } = reflection
  const give = (made: { destroy(): void }) => retireOrDestroy(device, made)
  let held = traced.releaseGrids(give)
  for (const side of traced.closureSides?.sides ?? []) held = side.releaseGrids(give) || held
  const borrowed = !!lent?.meshes.grid.view && traced.meshes.grid === lent.meshes.grid
  // Each of a grid's buffers and textures retired with its own bytes by its own dispose
  // (`viewResources`), the one owner of them: no wrapper declares them again.
  held = traced.releaseMeshes((view) => view.dispose()) || held
  const grid = borrowed ? lent!.releaseGrid() : undefined
  grid?.dispose()
  held = !!grid || held
  held = reflection.front.releaseGrids(gpu) || held
  traced.trace.groups = traced.trace.hardware.groups = undefined
  releaseRadianceCacheStage(traced.trace)
  return releaseTracedTranslucency(gpu) || held
}

/** The traced reflections' stop: all the session `rt` holds of the trace given back, each view's —
 *  the drawn one, the main one and those drawn beside it (`releaseEveryView`) —, each retired with
 *  the image that may still name it, and the refusals of its kernels forgotten: the start asks them
 *  again (`forgetRefusedKernels`). Whether it held any: the image after is then drawn again. */
export function releaseReflections(rt: WebgpuPagesRuntime) {
  forgetRefusedKernels(rt.vis)
  // The store lends its grid to the reflections alone once the bounce is off: theirs to give back.
  const lent = bounceRuns(rt.context) ? undefined : rt.bounce.screen
  return releaseEveryView(rt, (share) =>
    releaseView(rt.gpu.device, share as WebgpuView['gpu'], lent),
  )
}
