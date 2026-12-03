import { countBlendDraws, drawBlendRuns } from './draw.ts'
import { feedbackAttachment } from '../frame/prepare/attachments.ts'
import type { RankedPipelines } from './stagePipelines.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { frameRecord } from '../frame/frameRecord.ts'

/**
 * A render pass of the sky surfaces (`MATERIAL_FLAG.sky`): the pass of `colour` and `depth`, the texture-feedback target beside the colour
 * where the pipelines write it, which opens, sets the viewport to the target, draws the runs of the sky view of the expansion
 * (`expansionViews.ts`) the caller found open (`view`: `skyViewOf`) with the blend modes' own stage `pipelines`, and ends. The pass of the sky
 * (`encodeSkyPass.ts`) and of a face of the sky meshes' capture (`encodeSkyMeshFace.ts`) are two of it, one descriptor each: no layer of the
 * translucency draws a sky surface, and this draws nothing else but what `first` draws ahead of the runs, the pass open and its
 * feedback target bound or not (the sky module's backdrop, `encodeSkyPass.ts`). Returns the draws encoded, the slots left waiting
 * for a pipeline, and whether `first` drew.
 */
export function skyPass(
  label: string,
  colour: GPURenderPassColorAttachment,
  depth: GPURenderPassDepthStencilAttachment,
) {
  const targets: (GPURenderPassColorAttachment | null)[] = [colour, null]
  // Its feedback target is the last session's between two frames: put back at every close.
  const descriptor: GPURenderPassDescriptor = frameRecord({
    label,
    colorAttachments: targets,
    depthStencilAttachment: depth,
  })
  return (
    rt: WebgpuPagesRuntime,
    device: GPUDevice,
    encoder: GPUCommandEncoder,
    pipelines: RankedPipelines,
    view: number,
    first?: (
      rt: WebgpuPagesRuntime,
      device: GPUDevice,
      pass: GPURenderPassEncoder,
      feedback: boolean,
    ) => boolean,
  ) => {
    targets[1] = rt.vis.writesFeedback ? feedbackAttachment(rt) : null
    const pass = encoder.beginRenderPass(descriptor)
    pass.setViewport(0, 0, rt.gpu.targetSize[0], rt.gpu.targetSize[1], 0, 1)
    const firstDrawn = !!first?.(rt, device, pass, targets[1] !== null)
    const waiting = { slots: 0 }
    const encoded = drawBlendRuns(rt, device, pass, pipelines, { view, waiting })
    countBlendDraws(rt, encoded)
    pass.end()
    return { encoded, waiting: waiting.slots, first: firstDrawn }
  }
}
