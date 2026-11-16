import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'

/**
 * A fullscreen draw over one colour target, as the post chain's passes make it: the one
 * descriptor every pass begins with, rewritten in place — a pass reads it when it begins, so a
 * frame allocates none —, the target cleared, the triangle drawn with `groups` bound at 0 and 1,
 * over the whole target or, with `corner`, over its first `corner[0] × corner[1]` pixels.
 * `label` names the passes in the profile (`../../diagnostic/time/stage/passLabels.ts`).
 */
export function fullscreenDraw(label: string) {
  const attachment = { loadOp: 'clear', storeOp: 'store' } as GPURenderPassColorAttachment
  const descriptor: GPURenderPassDescriptor = { label, colorAttachments: [attachment] }
  const groups: GPUBindGroup[] = []
  return (
    encoder: GPUCommandEncoder,
    view: GPUTextureView,
    pipeline: GPURenderPipeline | undefined,
    group: GPUBindGroup,
    second?: GPUBindGroup,
    corner?: readonly number[],
  ) => {
    attachment.view = view
    // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
    // next write made one, at each draw.
    groups[0] = group
    if (second) groups[1] = second
    if (groups.length !== (second ? 2 : 1)) groups.length = second ? 2 : 1
    drawFullscreenTriangle(encoder, descriptor, pipeline, groups, corner?.[0], corner?.[1])
  }
}
