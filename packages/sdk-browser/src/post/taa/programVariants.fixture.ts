import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  commandArgs,
  type PassCommands,
} from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { createShapeMemo } from './historyShape.ts'
import { TAA_LEVEL_KNOBS } from './levels.ts'

/** The history of an 8 × 4 display at the finest level, two frames 31 apart, packed or not, on a
 *  kit's device of `options`. */
export const shapeFor = (options: Parameters<typeof fakeDevice>[0], packed = true) =>
  createShapeMemo(fakeDevice(options).device)(
    TAA_LEVEL_KNOBS.max,
    { frames: 2, interval: 31, packed },
    8,
    4,
  )

/** The subgroups of 32 lanes the adapter of the kit's device states. */
export const grantSubgroups = (device: GPUDevice) =>
  void ((device as unknown as { adapterInfo: object }).adapterInfo = {
    subgroupMinSize: 32,
    subgroupMaxSize: 32,
  })

/** `device`'s compute pipelines refused where `refuses` says, made at once or off the thread. */
export function refusePipelines(
  device: GPUDevice,
  refuses: (descriptor: GPUComputePipelineDescriptor) => boolean,
) {
  const raw = device as unknown as Record<string, (d: GPUComputePipelineDescriptor) => unknown>
  const create = raw.createComputePipeline.bind(device)
  raw.createComputePipeline = (d) => {
    if (refuses(d)) throw new Error('refused')
    return create(d)
  }
  raw.createComputePipelineAsync = async (d) => raw.createComputePipeline(d)
}

/** The labels of the modules of the update (`resolve`) the `computePasses` set. */
export const resolveLabelsOf = (computePasses: { commands: PassCommands }[]) =>
  computePasses.flatMap(({ commands }) =>
    commandArgs(commands, 'setPipeline')
      .map(([pipeline]) => pipeline as { entryPoint: string; module: { label: string } })
      .filter(({ entryPoint }) => entryPoint === 'resolve')
      .map(({ module }) => module.label),
  )
