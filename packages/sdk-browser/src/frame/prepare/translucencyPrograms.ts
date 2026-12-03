// THE PROGRAMS OF THE TRANSLUCENCY TARGETS (`../../blend/translucency.ts`), one list: asked by the
// frame that makes the targets (`makeTranslucencyTargets`, `targets.ts`), and compiled before the
// layers a session gains are granted the targets that hold them (`prepareGrantedTranslucency`), so
// that the frame making those finds them made and no image is held on them — with the temporal
// pass's steps that read smaller ones, which the image the layers join in binds.
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { displayApart, type FrameSize } from '../backend/state/renderScale.ts'
import { composePipelinesOf, latePipelinesOf } from '../../blend/translucencyCompose.ts'
import { translucencyDepthPipelines } from '../../blend/translucencyDepth.ts'
import { upsampleResponsivePipelines } from '../../blend/translucencyResponsive.ts'
import { translucencyPassBit } from '../../blend/translucencyPasses.ts'
import { imagePasses } from '../../blend/translucencyPhase.ts'
import { translucencyExtentOf } from './targetAllocation.ts'
import { prepareTaaReduced } from '../../post/taa/reducedReach.ts'

/** The programs translucency targets run: the compositions where they hold layers (`active`); where
 *  they are smaller than the image (`scaled`), the downsample of their depth, the marks of their
 *  responsiveness and the compositions that scale them up; the late composition where a set is
 *  drawn after the motion blur (`late`). */
export const translucencyPrograms = (
  device: GPUDevice,
  active: boolean,
  scaled: boolean,
  late: boolean,
) => [
  ...(active ? composePipelinesOf(device, scaled) : []),
  ...(scaled
    ? [...translucencyDepthPipelines(device), ...upsampleResponsivePipelines(device)]
    : []),
  ...(late ? latePipelinesOf(device, scaled) : []),
]

/** The size of the frame targets in place: their render size and the scale they were made at, the
 *  display's, and whether the display has a colour of its own. */
export const sizeInPlace = (gpu: WebgpuPagesRuntime['gpu']): FrameSize => ({
  renderWidth: gpu.allocatedSize[0],
  renderHeight: gpu.allocatedSize[1],
  scale: gpu.allocatedScale,
  width: gpu.displaySize[0],
  height: gpu.displaySize[1],
  apart: displayApart(gpu),
})

/**
 * The programs of the translucency targets that hold the layers of `passes` (`translucencyPassBit`)
 * about to join the session, compiled before the frame makes those targets, no frame waiting: the
 * first layers a session gains are granted their targets once this settled (`frontGranted`,
 * `../../blend/growth.ts`), and a layer drawn after the motion blur that joins makes the frame add
 * the late set. Read as that frame reads them (`makeTranslucencyTargets`): holding layers, smaller
 * where the settings make them so at the size in place, the late set where the scene's layers or
 * these are drawn after the motion blur. Where they are smaller, the temporal pass's steps that read
 * them too (`prepareTaaReduced`), which the image the layers join in binds. A program made already
 * settles at once.
 */
export function prepareGrantedTranslucency(rt: WebgpuPagesRuntime, passes: number) {
  const device = rt.gpu.device
  if (!device) return undefined
  const scaled = translucencyExtentOf(rt, sizeInPlace(rt.gpu)).scaled,
    late = ((imagePasses(rt) | passes) & translucencyPassBit('afterMotionBlur')) !== 0
  return Promise.all([
    ...translucencyPrograms(device, true, scaled, late).map((program) => program.prepare()),
    prepareTaaReduced(rt, scaled),
  ])
}
