import { RESPONSIVE_BYTES, createResponsive, marksResponsive } from '../../blend/responsive.ts'
import { RESPONSIVE_CLEAR_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { taaWanted } from '../backend/state/gpu.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'
import { responsiveCode } from '../../visibility/types.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

/**
 * Whether the blend programs are compiled for the responsiveness pass: the temporal pass runs and
 * an item of the pass marks a responsiveness (`responsive`), one a class move retired included —
 * kept for the move back, which then draws its marks from its first image, no frame waiting, as
 * the stages ahead of the pass are started for it. What the programs are built and widened with
 * reads it (`buildBlendPipelines`, the feedback variant, each write of the items' records:
 * `refreshBlendScene`), so a layer's join widens them by what it brings alone; what an image draws
 * and asks reads `wantsResponsive`.
 */
export const programsResponsive = (rt: WebgpuPagesRuntime) =>
  rt.blendState.blendGpu.length > 0 && rt.blendState.responsive && taaWanted(rt.gpu)

/** Whether the image writes the responsiveness into a target of its own, which its temporal pass
 *  reads: the programs are compiled for it (`programsResponsive`) and an item it marks for is
 *  drawn — none while a class move retired every item (`drawnBlendItems`). */
export const wantsResponsive = (rt: WebgpuPagesRuntime) =>
  drawnBlendItems(rt.blendState) > 0 && programsResponsive(rt)

/** Whether the `layers` about to join make the programs compiled for the responsiveness pass once
 *  drawn (`programsResponsive`): the temporal pass runs and one of them, not a sky surface, marks a
 *  responsiveness (`marksResponsive`, a level that is not `off`) — so the programs they reach are
 *  compiled responsive before they join (`layersCompiled`, `../../blend/growth.ts`). */
export const joinsResponsive = (
  rt: WebgpuPagesRuntime,
  layers: readonly { surface: PageSurface }[],
) =>
  taaWanted(rt.gpu) &&
  layers.some(
    ({ surface }) =>
      surface.sky !== true && marksResponsive(surface) && responsiveCode(surface.responsive) !== 0,
  )

/** Whether this image's blend pass writes the responsiveness, which is then cleared first and the
 *  temporal analysis reads. */
export const writesResponsive = (rt: WebgpuPagesRuntime) =>
  !!rt.vis.blendPipelines && wantsResponsive(rt)

/** The responsive target at `width`×`height`: made with the targets or later. */
export function makeResponsive(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  width: number,
  height: number,
) {
  rt.gpu.responsive = createResponsive(device, width, height)
}

/** The responsiveness the transparents blend into this image, when they write it. */
export const activeResponsive = (rt: WebgpuPagesRuntime) =>
  wantsResponsive(rt) ? rt.gpu.responsive : undefined

/** Releases the responsive target and its cost, when there is one. */
function releaseResponsive(rt: WebgpuPagesRuntime) {
  const { gpu } = rt
  if (!gpu.responsive) return
  const [width, height] = gpu.allocatedSize
  gpu.responsive.dispose()
  gpu.responsive = undefined
  gpu.targetBytes -= width * height * RESPONSIVE_BYTES
}

/**
 * Clears the responsiveness the transparents blend into this image, and returns it: the target
 * made with the targets, or one made at the first image that wants it and kept with them. An image
 * where they do not write it clears nothing and returns nothing; the target stays while the
 * programs are compiled for it (`programsResponsive`) — every marking item retired by a class move
 * keeps it for the move back, as the pass's other targets — and goes once they no longer are (the
 * temporal pass turned off).
 */
export function clearResponsive(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const { gpu } = rt
  if (!programsResponsive(rt)) releaseResponsive(rt)
  if (!writesResponsive(rt)) return undefined
  if (!gpu.responsive) {
    const [width, height] = gpu.allocatedSize
    gpu.targetBytes += width * height * RESPONSIVE_BYTES
    makeResponsive(rt, device, width, height)
  }
  gpu.responsive!.clear(encoder, RESPONSIVE_CLEAR_PASS)
  return gpu.responsive
}
