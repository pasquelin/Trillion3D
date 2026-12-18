// The strands' sky occlusion a view holds (`HairViewGpu.skyAo`), which only the ambient occlusion's
// code lays (`encodeHairSkyAo`), is given back at the occlusion's stop or a view's park
// (`releaseHairSkyAo`): its texture and parameters retired with the image that may still name them,
// destroyed once none may, the view holding none and counting no byte of it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { ensureSkyAo, releaseHairSkyAo } from './skyAoPass.ts'
import type { HairViewGpu } from './viewGpu.ts'
import { madeAlive } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'

test("the strands' sky occlusion of a view is given back, retired with the image that may name it", () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const hair = { inputs: { size: [64, 32] } } as unknown as HairViewGpu
  assert.ok(ensureSkyAo(hair, device, [64, 32]), 'made')
  /** The sky occlusion's buffers and textures the device made and has not destroyed. */
  const alive = () => madeAlive(gpu, (label) => !!label?.includes('sky occlusion')).length
  assert.equal(alive(), 2, 'its texture and its parameters')
  // An image being encoded, which may name them.
  openEncoder(device, () => device.createCommandEncoder())
  assert.equal(releaseHairSkyAo({ hair }), true)
  assert.equal(hair.skyAo, undefined, 'the view holds none')
  assert.equal(alive(), 2, 'none destroyed while an image may name it')
  destroyAllRetired(device)
  assert.equal(alive(), 0, 'given back')
  assert.equal(releaseHairSkyAo({ hair }), false, 'nothing left to give back')
  assert.equal(releaseHairSkyAo({}), false, 'a view with no strands holds none')
})
