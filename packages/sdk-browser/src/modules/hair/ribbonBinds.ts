import { bufferEntries } from '../../gpu/core/computeBindings.ts'
import { SEGMENT_VERTICES } from './transmittanceWgsl.ts'

/** What a pass reads of an instance drawn in an image. */
export interface DrawnInstance {
  /** The control points of the instance's group: the segments its ribbons are drawn from. */
  readonly pointCount: number
  /** The bind group 0 of `pipeline`: the group's points and tangents and the instance's block. */
  group(pipeline: GPUComputePipeline | GPURenderPipeline): GPUBindGroup
}

/** Draws in `pass` the ribbons of each instance of `drawn` by `pipeline`, set before: the instance's
 *  group 0, then the segments of its points. */
export function drawRibbons(
  pass: GPURenderPassEncoder,
  pipeline: GPURenderPipeline,
  drawn: readonly DrawnInstance[],
) {
  for (const instance of drawn) {
    pass.setBindGroup(0, instance.group(pipeline))
    pass.draw(instance.pointCount * SEGMENT_VERTICES)
  }
}

/**
 * The bind groups 0 of an instance, one for each pipeline that draws it: a group's points and tangents and the instance's block are for good,
 * so a pipeline's group is made at its first draw and kept as long as the pipeline is (the count of pipelines that take turns is the passes'
 * own, not held here).
 */
export function instanceGroups(
  device: GPUDevice,
  points: GPUBuffer,
  tangents: GPUBuffer,
  uniform: GPUBuffer,
): DrawnInstance['group'] {
  const groups = new WeakMap<object, GPUBindGroup>()
  return (pipeline) => {
    let held = groups.get(pipeline)
    if (!held) {
      held = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: bufferEntries([points, tangents, uniform]),
      })
      groups.set(pipeline, held)
    }
    return held
  }
}
