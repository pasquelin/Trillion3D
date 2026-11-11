import { computeStorageEntry, computeTextureEntry } from '../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { sharedGpuDevice } from '../../gpu/core/sessionHandle.ts'
import { BC6H_ENCODE_CODE, BC6H_ENCODE_ENTRY } from './bc6hWgsl.ts'

/** The pool format a working texture fills by the BC6H blocks it encodes of its levels
 *  (`../virtual/scratchBlocks.ts`). */
export const BC6H_POOL: GPUTextureFormat = 'bc6h-rgb-ufloat'

/** The format a working texture bound for a pool of `format` holds its levels in: a pool of BC6H
 *  blocks takes the blocks of a chain of half floats. */
export const workingFormat = (format: GPUTextureFormat): GPUTextureFormat =>
  format === BC6H_POOL ? 'rgba16float' : format

const LABEL = 'Trillion3D texture BC6H blocks'

/** The BC6H encoder's layout and program (`bc6hWgsl.ts`), made once a device — the device itself,
 *  never a session's handle —, compiled off the frame. */
export const bc6hEncoder = (device: GPUDevice) => encoderOf(sharedGpuDevice(device))

const encoderOf = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [computeTextureEntry(0, 'unfilterable-float'), computeStorageEntry(1, true)],
  })
  const module = device.createShaderModule({ label: LABEL, code: BC6H_ENCODE_CODE })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  return { layout, stage: preparedComputeStage(device, pipelineLayout, module, BC6H_ENCODE_ENTRY) }
})
