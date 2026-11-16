// The volume an image traces the strands' light through is the one it voxelized
// (`HairVoxelState.encoded`): an image that voxelizes nothing — its kernels compiling after a
// setting that picks them moved — leaves its light no volume, where the light traced the volume
// held, an image before's voxels, frozen while the kernels compiled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { createHairBounds } from './boundsPass.ts'
import type { HairVoxelSettings } from './inputs.ts'
import { createHairVoxelState, encodeHairVoxels, type HairVoxelFrame } from './voxelPass.ts'

/** A volume of pages of 8 voxels a side, its page index found on the GPU, no opaque surface injected. */
const settings = {
  worldSize: 0.01,
  pageResolution: 8,
  pageCountPerDim: 2,
  aabbScale: 1,
  adaptive: false,
  gpuDriven: true,
  invalidateEmptyPageIndex: false,
  injectOpaqueDepth: false,
  minPageIndexResolution: 1,
  maxPageIndexResolution: 8,
  correctionSpeed: 0,
  correctionThreshold: 0,
  biasCount: 0,
  markCount: 0,
} as unknown as HairVoxelSettings

test('an image whose kernels compile leaves its light no volume of an image before', async () => {
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const state = createHairVoxelState()
  const bounds = createHairBounds(device, 2, false)
  bounds.update.entryCount = 1
  bounds.update.registeredCount = 2
  const frame: HairVoxelFrame = {
    settings,
    macroGroups: [
      { supportsVoxelization: true, bounds: { box: [0, 0, 0, 0.1, 0.1, 0.1] } },
    ] as unknown as HairVoxelFrame['macroGroups'],
    bounds,
    instances: [],
    eye: [0, 0, 0],
    viewBuffer: device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM }),
    depthView: {} as GPUTextureView,
    fail: (error) => {
      throw error
    },
  }
  const image = (asked: HairVoxelFrame) =>
    encodeHairVoxels(device, device.createCommandEncoder(), state, asked)
  let set = image(frame)
  for (let round = 0; !set && round < 8; round++) {
    await pipelinesSettled(device)
    await new Promise((resolve) => setImmediate(resolve))
    set = image(frame)
  }
  assert.ok(set, 'voxelized once its kernels compiled')
  assert.equal(state.encoded, set, "the image's volume, traced by its light")
  // The opaque depth injected: a kernel of its own, compiling, so this image voxelizes nothing.
  const injected = { ...frame, settings: { ...settings, injectOpaqueDepth: true } }
  assert.equal(image(injected), undefined, 'nothing voxelized while the kernel compiles')
  assert.equal(state.encoded, undefined, 'no volume for its light')
  assert.equal(state.set, set, 'the volume still held, made again by no image')
  // Voxelized again with the settings of before, then an image no macro group of which voxelizes.
  assert.equal(image(frame), set)
  assert.equal(state.encoded, set)
  assert.equal(image({ ...frame, macroGroups: [] }), undefined)
  assert.equal(state.encoded, undefined, 'none voxelized, none traced')
})
