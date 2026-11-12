import { withEmissiveAo } from '../../materials/surface/surfaceAllocation.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { swapSurfaces } from '../backend/state/gpu.ts'
import { replacesStages } from '../../diagnostic/experiments/gpuVariant.ts'

/** A diagnostic GPU variant that replaces a stage (`replacesStages`), or the feedback A/B's session: their
 *  stages have no twin without an output, so the pipelines keep every one (`wantsEmissiveAo`, `wantsFeedback`). */
export const keepsEveryOutput = ({ context }: Pick<WebgpuPagesRuntime, 'context'>) =>
  replacesStages(context.diagnosticGpuVariant) || context.feedbackTargetAB === true

/**
 * Whether an image needs the emission-and-occlusion layer, as its preparation sees it: one of its
 * opaque surfaces can emit or occlude (`ShadeCensus.emits`); or a diagnostic variant or the
 * feedback A/B runs, whose stages have no twin without it.
 * A surface that comes to emit later is heard by the census at the next frame entry, which holds
 * the image until the classes that write the layer are compiled (`../loop/framePipelines.ts`).
 */
export function wantsEmissiveAo(rt: WebgpuPagesRuntime) {
  if (keepsEveryOutput(rt)) return true
  return !!rt.vis.shadeCensus?.emits
}

/**
 * Before an image's resolve: the classes in place write the layer once a surface came to emit or
 * occlude — switched at the frame entry the census heard it, or a row showed one
 * (`emissiveAoShown`), compiled (`../loop/framePipelines.ts`). The drawn view's surfaces then get the
 * layer in place of its stand-in, the other targets kept.
 */
export function followEmissiveAo(rt: WebgpuPagesRuntime) {
  const { vis, gpu } = rt,
    surfaces = gpu.surfaces
  if (!vis.writesEmissiveAo || !surfaces || surfaces.hasEmissiveAo || !gpu.device) return
  swapSurfaces(gpu, surfaces, withEmissiveAo(gpu.device, surfaces))
}
