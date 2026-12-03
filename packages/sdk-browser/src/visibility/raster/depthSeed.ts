import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { VIS_UNIFORM_BYTES } from '../../gpu/bind/bindLayout.ts'
import { heldGroup } from '../../gpu/bind/bindIdentity.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
  sequentialEntries,
} from '../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { SEED_ENTRY, SEED_SIDE, depthSeedSource } from './depthSeedWgsl.ts'
import type { GpuRasterInput } from './types.ts'

/** The seed's module and pipeline label. */
const DEPTH_SEED_LABEL = 'Trillion3D software depth seed'

/** The seed's layout and pipeline (`depthSeedWgsl.ts`), made once a device with the raster it
 *  seeds: its compile started off the frame, no frame waiting for it — the image is the same
 *  without the seed, which runs once it landed. */
const seedStage = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: DEPTH_SEED_LABEL,
    entries: [
      computeBufferEntry(0, 'storage'),
      computeUniformEntry(1, { minBindingSize: VIS_UNIFORM_BYTES }),
      computeTextureEntry(2, 'depth'),
    ],
  })
  const module = device.createShaderModule({ label: DEPTH_SEED_LABEL, code: depthSeedSource() })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const stage = preparedComputeStage(
    device,
    pipelineLayout,
    module,
    SEED_ENTRY,
    undefined,
    DEPTH_SEED_LABEL,
  )
  return { layout, stage: stage.start() }
})

/** The seed of a raster over the plane of keys `work`, its targets `width` × `height`: its group,
 *  made again when the image's uniform or depth moved. */
export function createDepthSeed(device: GPUDevice, work: GPUBuffer, width: number, height: number) {
  const { layout, stage } = seedStage(device)
  const held = heldGroup()
  const columns = ceilDiv(width, SEED_SIDE),
    rows = ceilDiv(height, SEED_SIDE)
  return {
    /** The seed of the image `input` draws, in `compute`, once its pipeline landed: the dispatches
     *  encoded, none before. */
    encode(compute: GPUComputePassEncoder, input: GpuRasterInput) {
      if (!stage.ready) return 0
      const pipeline = stage.get()!
      const { next } = held.identity
      next[0] = input.uniform
      next[1] = input.depthView
      next.length = 2
      if (held.identity.moved() || !held.group)
        held.group = device.createBindGroup({
          label: DEPTH_SEED_LABEL,
          layout,
          entries: sequentialEntries([
            { buffer: work },
            { buffer: input.uniform, size: VIS_UNIFORM_BYTES },
            input.depthView,
          ]),
        })
      compute.setPipeline(pipeline)
      compute.setBindGroup(0, held.group)
      compute.dispatchWorkgroups(columns, rows)
      return 1
    },
  }
}
