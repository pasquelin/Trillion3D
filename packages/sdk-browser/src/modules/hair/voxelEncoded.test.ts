// The volume an image traces the strands' light through is the one it voxelized
// (`HairVoxelState.encoded`): an image that voxelizes nothing — its kernels compiling after a
// setting that picks them moved — leaves its light no volume, where the light traced the volume
// held, an image before's voxels, frozen while the kernels compiled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { createHairBounds } from './boundsPass.ts'
import { createHairVoxelState, encodeHairVoxels, type HairVoxelFrame } from './voxelPass.ts'
import { macroGroups, settings } from './voxelFrame.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

test('an image whose kernels compile leaves its light no volume of an image before', async () => {
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const state = createHairVoxelState()
  const bounds = createHairBounds(device, 2, false)
  bounds.update.entryCount = 1
  bounds.update.registeredCount = 2
  const frame: HairVoxelFrame = {
    settings,
    macroGroups,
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
    await turns(1)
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
