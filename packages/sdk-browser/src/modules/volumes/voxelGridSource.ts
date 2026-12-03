import { hypot3 } from '../../../../math/src/float/hypot.ts'
import { computeBufferEntry } from '../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { DENSITY_VOLUME_GRID_SAMPLE_BINDING } from './gridSampleWgsl.ts'
import type { Placement } from './liveShadingState.ts'
import type { GridSource } from './voxelGrid/gridRasterize.ts'

/**
 * A VOLUME AS THE VOXEL GRIDS TAKE IT (`GridSource`), a record a view holds and each image writes again (`writeSource`): its bounds in the world, its
 * box, and the program and group its material is sampled with at the voxels of a grid (`sampleSource`, one function for every source, the group of a
 * samples buffer made once). The sources are listed by `gridSourcesOf` (`./voxelGridSources.ts`).
 */

/** The layout of the second group of the pass that samples a volume's material at the voxels of a grid: the buffer of samples. */
export const gridSampleLayoutOf = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D density volume grid samples',
    entries: [computeBufferEntry(DENSITY_VOLUME_GRID_SAMPLE_BINDING.binding, 'storage')],
  }),
)

/** The smallest voxel a volume asks: its bounds over its resolution along the axis where the voxel is smallest, in the world; 0.001 at least. */
function minimumVoxelSizeOf(item: Placement) {
  const m = item.toWorld
  let least = Infinity
  for (let axis = 0; axis < 3; axis++)
    least = Math.min(
      least,
      (2 * item.extent[axis] * hypot3(m[4 * axis], m[4 * axis + 1], m[4 * axis + 2])) /
        Math.max(item.entry.resolution[axis], 1),
    )
  return Math.max(least, 0.001)
}

/** The group of the samples buffer `samples` (`gridSampleLayoutOf`), made once a buffer, where each sample made one. */
const sampleGroups = new WeakMap<GPUBuffer, GPUBindGroup>()

/** The pass that samples a volume's material at the voxels of a grid. */
const SAMPLE_PASS: GPUComputePassDescriptor = { label: 'Trillion3D density volume grid sample' }

/** A volume as the voxel grids take it (`GridSource`), a record the view holds and each image writes again: its bounds in the world, its box, and the
 *  program and group its material is sampled with (`sampleSource`). */
export interface HeldSource {
  readonly volume: {
    origin: [number, number, number]
    extent: [number, number, number]
    radius: number
    minimumVoxelSize: number
  }
  readonly boxMin: [number, number, number]
  readonly boxMax: [number, number, number]
  device: GPUDevice
  pipeline: GPUComputePipeline
  group: GPUBindGroup
  readonly sample: GridSource['sample']
}

/** Encodes the volume's program over the tiles of a grid (`GridSource.sample`), the record it is called on read: one function for every source, where
 *  each image made one. */
function sampleSource(
  this: HeldSource,
  encoder: GPUCommandEncoder,
  samples: GPUBuffer,
  args: GPUBuffer,
) {
  const { device } = this
  let samplesGroup = sampleGroups.get(samples)
  if (!samplesGroup) {
    samplesGroup = device.createBindGroup({
      layout: gridSampleLayoutOf(device),
      entries: [
        { binding: DENSITY_VOLUME_GRID_SAMPLE_BINDING.binding, resource: { buffer: samples } },
      ],
    })
    sampleGroups.set(samples, samplesGroup)
  }
  const pass = encoder.beginComputePass(SAMPLE_PASS)
  pass.setPipeline(this.pipeline)
  pass.setBindGroup(0, this.group)
  pass.setBindGroup(1, samplesGroup)
  pass.dispatchWorkgroupsIndirect(args, 0)
  pass.end()
}

/** A source of nothing yet, to be written (`writeSource`). */
export const newSource = (): HeldSource => ({
  volume: { origin: [0, 0, 0], extent: [0, 0, 0], radius: 0, minimumVoxelSize: 0 },
  boxMin: [0, 0, 0],
  boxMax: [0, 0, 0],
  device: undefined as unknown as GPUDevice,
  pipeline: undefined as unknown as GPUComputePipeline,
  group: undefined as unknown as GPUBindGroup,
  sample: sampleSource,
})

/** Writes the source of the volume `item` into `into`: its world bounds (`Placement.world`), its smallest voxel, its box, and what it is sampled with. */
export function writeSource(
  into: HeldSource,
  item: Placement,
  device: GPUDevice,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
) {
  const { world } = item
  const { volume } = into
  for (let k = 0; k < 3; k++) {
    volume.origin[k] = world.origin[k]
    volume.extent[k] = world.extent[k]
    into.boxMin[k] = world.origin[k] - world.extent[k]
    into.boxMax[k] = world.origin[k] + world.extent[k]
  }
  volume.radius = world.radius
  volume.minimumVoxelSize = minimumVoxelSizeOf(item)
  into.device = device
  into.pipeline = pipeline
  into.group = group
  return into
}
