// The engine's zero image (`zeroImage`): one texture a format in a device's tenure, which a program
// binds where the image it reads is not made — the filters' unused slot, the rect lights' and the
// clouds' stand-ins, the post materials' missing depth and stencil share it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from './deviceOwners.ts'
import { holdDeviceTenure } from './deviceTenure.ts'
import { zeroImage } from './standIns.ts'

installGpuGlobals()

// Behaviour: in one tenure the zero image of a format is one texture however often it is asked,
// and another format's another. Mutant: one zero image made for every format binds an image of the
// wrong format where another is read, and this fails.
test('the zero image is one texture a format in a tenure', () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  const colour = zeroImage(claim.device, 'rgba16float')
  assert.equal(zeroImage(claim.device, 'rgba16float'), colour, 'one for its format')
  assert.notEqual(zeroImage(claim.device, 'rgba8unorm'), colour, 'another for another format')
  claim.release()
  world()
})
