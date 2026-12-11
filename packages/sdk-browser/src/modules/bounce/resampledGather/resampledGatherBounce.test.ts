// The reservoirs gather the pixels' indirect light only where the bounce lights the image
// (`encodeResampledGather`, `bounceLitImage`): with the bounce off — the host's `bounce: false`,
// the module off, the session waking for its code — the image is the sky light's, as the documented
// `bounce: false` image is, whatever the final gather method says. The runtime holds what the gather
// reads past its guard (`gatherRuntime`): the control, the bounce on, reaches the kernels.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { gatherRuntime } from '../gatherRuntime.fixture.ts'
import { encodeResampledGather } from './frame.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

const RESERVOIRS = {
  finalGatherAlgorithm: 'reservoirs',
  viewProbeSceneTraces: true,
  viewProbeHardwareRayTracing: true,
}

/** The kernels the gather asked of a device of its own, the bounce's word `wanted`, a turn of the
 *  event loop after: a compile started off the frame has reached the device. */
async function kernelsAsked(wanted: boolean) {
  const gpu = fakeDevice()
  encodeResampledGather(
    gatherRuntime(gpu.device, RESERVOIRS, wanted),
    gpu.device,
    gpu.device.createCommandEncoder(),
  )
  await turns(1)
  return gpu.computePipelines.length
}

test('without the bounce the reservoirs gather nothing: no kernel asked, nothing encoded', async () => {
  assert.equal(await kernelsAsked(false), 0, 'no kernel asked')
})

test('the control: the bounce lighting the image, the gather asks its kernels', async () => {
  assert.ok((await kernelsAsked(true)) > 0, 'its kernels asked')
})
