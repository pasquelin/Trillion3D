import { buildComputeStage } from '../../gpu/core/computeStages.ts'
import { computeBufferEntry } from '../../gpu/core/computeBindings.ts'
import { DAG_ARM_BINDING, DAG_ARM_CONSTANTS } from './shader/armWgsl.ts'

/** The arming kernel's group layout: the counts read, the arguments written, at their bindings. */
export const dagArmLayout = (device: GPUDevice) =>
  device.createBindGroupLayout({
    entries: [
      computeBufferEntry(DAG_ARM_BINDING.work, 'read-only-storage'),
      computeBufferEntry(DAG_ARM_BINDING.args, 'storage'),
    ],
  })

/**
 * The arming kernel of the cut's `module` (`shader/armWgsl.ts`) on `layout`, its list words the
 * counters' own (`DAG_ARM_CONSTANTS`): one pipeline for every cut of the module, whatever its size,
 * its group binding `work` from the counters (`dagArmGroup`). Compiled off the thread, asked with
 * the cut's stages (`stages.ts`). What the device refuses, of its pipeline layout or of the
 * pipeline, rejects the promise (`buildComputeStage`).
 */
export const buildDagArm = (
  device: GPUDevice,
  module: GPUShaderModule,
  layout: GPUBindGroupLayout,
) => buildComputeStage(device, [layout], module, 'dagArm', DAG_ARM_CONSTANTS)

/** The arming kernel's one group, over the cut's `work` from its word `base` — the first frame
 *  counter, aligned for a binding's offset (`shader/floorWgsl.ts`, `dagWorkLayout`) — and its
 *  arguments `args`. */
export const dagArmGroup = (
  device: GPUDevice,
  layout: GPUBindGroupLayout,
  work: GPUBuffer,
  args: GPUBuffer,
  base: number,
) =>
  device.createBindGroup({
    layout,
    entries: [
      { binding: DAG_ARM_BINDING.work, resource: { buffer: work, offset: base * 4 } },
      { binding: DAG_ARM_BINDING.args, resource: { buffer: args } },
    ],
  })
