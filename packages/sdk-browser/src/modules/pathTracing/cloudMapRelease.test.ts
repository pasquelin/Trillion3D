// The clouds' two maps given back (`PathTracingGpu.releaseCloudMap`) — the clouds no more wanted, or their side moved — may still be
// named by the image being encoded: destroyed at once, that image's trace bound destroyed textures.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { PathTracingGpu } from './gpuState.ts'

test('the clouds’ maps let go are retired with the image that may name them, their bytes given back at once', () => {
  const gpu = fakeDevice()
  const limit = 1 << 20
  const ledger = installGpuDeviceLedger(gpu.device, { limit: () => limit })
  const tracer = Object.assign(Object.create(PathTracingGpu.prototype) as object, {
    device: gpu.device,
    made: [],
    cloudMaps: [],
    cloudMapViews: [],
  }) as unknown as PathTracingGpu
  tracer.setCloudMap(8)
  const maps = tracer.cloudMaps
  assert.equal(maps.length, 2)
  const encoder = openEncoder(gpu.device, () => gpu.device.createCommandEncoder())
  tracer.releaseCloudMap()
  assert.deepEqual(tracer.cloudMaps, [])
  assert.equal(ledger.room, limit, 'their bytes given back at once')
  assert.equal(
    maps.some((map) => gpu.destroyed.includes(map)),
    false,
    'the image being encoded may name them',
  )
  destroyRetired(gpu.device, encoder)
  assert.equal(
    maps.every((map) => gpu.destroyed.includes(map)),
    true,
  )
})
