import { writeBlendView } from '../../../blend/uniforms.ts'
import { refreshTransparentSpans } from '../../../blend/transparent/spans.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { passReady } from '../../../frame/render/encodeBlend.ts'
import { onlyWaterUnseen } from '../../water/engine.ts'

/**
 * Whether the depth pass of the translucent object shadows can draw the transparents at this image: they were prepared for it
 * (`prepareBlend`), or were left unprepared because all of them are a water out of view, whose shadow may fall in view all the same. What
 * the pass reads of them is then written here, and nothing else of the preparation: the deformed clusters, the pages that
 * moved, and the view, whose clocks a graph reads.
 */
export function transparentsReady(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const { blendState, run, vis } = rt
  if (blendState.preparedFrame === run.frame) return true
  if (!passReady(rt) || !onlyWaterUnseen(rt)) return false
  if (blendState.table) vis.deformationCode?.encodeDeformedEntries(rt, encoder, blendState.table)
  refreshTransparentSpans(rt)
  writeBlendView(rt, device)
  return true
}
