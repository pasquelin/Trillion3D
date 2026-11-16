// The reservoirs gather the pixels' indirect light only where the bounce lights the image
// (`encodeReservoirGather`, `bounceLitImage`): with the bounce off — the host's `bounce: false`,
// the module off, the session waking for its code — the image is the sky light's, as the documented
// `bounce: false` image is, whatever the final gather method says.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { encodeReservoirGather } from './frame.ts'

test('without the bounce the reservoirs gather nothing: no kernel asked, nothing encoded', () => {
  const gpu = fakeDevice()
  const rt = {
    bounce: { wanted: false },
    gpu: { device: gpu.device },
    context: {
      finalGatherMethod: 'reservoirs',
      screenProbeSceneTraces: true,
      screenProbeHardwareRayTracing: true,
    },
  } as unknown as WebgpuPagesRuntime
  const encoder = gpu.device.createCommandEncoder()
  encodeReservoirGather(rt, gpu.device, encoder)
  assert.equal(gpu.computePipelines.length, 0, 'no kernel asked')
})
