// A volume as the voxel grids take it at each image makes nothing (`writeSource`, `sampleSource`):
// its record — bounds, box, program and group — is the view's, written again, and its material is
// sampled by one function for every source, the group of a samples buffer made once — where each
// image made the record, its box's two lists, the bounds' and the voxel sizes' lists and a sampling
// closure, and each sampling of each grid a group. Measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made
// an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { Placement } from './liveShadingState.ts'
import { worldBoundsOf } from './volumeLod.ts'
import { newSource, writeSource } from './voxelGridSource.ts'

installGpuGlobals()

test('a volume as the grids take it is written and sampled at each image making nothing, a group a samples buffer', () => {
  const { device } = fakeDevice()
  let groups = 0
  const createBindGroup = device.createBindGroup.bind(device)
  device.createBindGroup = (descriptor) => (groups++, createBindGroup(descriptor))
  // A volume of 8³ voxels, its box of 4 voxels a side about its centre, twice its size in the world.
  const toWorld = Float64Array.of(2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 1, 2, 3, 1)
  const item = {
    toWorld,
    centre: [4, 4, 4],
    extent: [4, 4, 4],
    entry: { resolution: [8, 8, 8] },
    world: worldBoundsOf(toWorld, [4, 4, 4], [4, 4, 4]),
  } as unknown as Placement
  const pipeline = {} as GPUComputePipeline,
    group = {} as GPUBindGroup
  const storage = (size: number) => device.createBuffer({ size, usage: GPUBufferUsage.STORAGE })
  // The two grids' samples buffers, the ortho grid's and the frustum grid's, and their arguments.
  const ortho = storage(64),
    frustum = storage(64),
    args = storage(16)
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroupsIndirect() {},
    end() {},
  }
  const encoder = { beginComputePass: () => pass } as unknown as GPUCommandEncoder
  const source = writeSource(newSource(), item, device, pipeline, group)
  assert.deepEqual([...source.volume.origin, ...source.volume.extent], [9, 10, 11, 8, 8, 8])
  assert.deepEqual([...source.boxMin, ...source.boxMax], [1, 2, 3, 17, 18, 19])
  assert.equal(source.volume.minimumVoxelSize, 2, 'a voxel, twice its size in the world')
  const image = () => {
    writeSource(source, item, device, pipeline, group)
    source.sample(encoder, ortho, args)
    source.sample(encoder, frustum, args)
  }
  image()
  assert.equal(groups, 2, 'a group a samples buffer')
  const bytes = grown(image)
  assert.equal(groups, 2, 'made once')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
