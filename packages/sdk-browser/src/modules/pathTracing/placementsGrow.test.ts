// The placements' table grows in a buffer of its own (`PathTracingGpu.writePlacements`), admitted by the device's budget beside the one it
// replaces. Destroyed before the new one was made outside any admission, a full budget threw the allocation's refusal with the old buffer
// already destroyed and still the one the trace binds (a validation error at the next image), its bytes counted nowhere.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { PathTracingGpu } from './gpuState.ts'

/** A tracer holding only its placements' table, of 16 bytes, on a device whose budget is `limit()` bytes. */
function tracerOn(limit: () => number) {
  const gpu = fakeDevice()
  const ledger = installGpuDeviceLedger(gpu.device, { limit })
  const placements = gpu.device.createBuffer({
    label: 'placements',
    size: 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const tracer = Object.assign(Object.create(PathTracingGpu.prototype) as object, {
    device: gpu.device,
    placements,
    made: [placements],
    airSide: 0,
    cloudMaps: [],
  }) as unknown as PathTracingGpu
  return { gpu, ledger, tracer, placements }
}

test('a table the budget refuses leaves the placements held whole and bound, and says so', () => {
  const { gpu, tracer, placements } = tracerOn(() => 100)
  assert.equal(tracer.writePlacements(new Uint32Array(25)), false)
  assert.equal(tracer.placements, placements, 'the trace binds the buffer held')
  assert.equal(gpu.destroyed.includes(placements), false, 'not destroyed')
  assert.equal(tracer.inPlaceBytes(), 16)
})

test('a table admitted grows to the next power of two beside the old one, retired with the image that may name it, its bytes counted', () => {
  let limit = 100
  const { gpu, ledger, tracer, placements } = tracerOn(() => limit)
  limit = 1 << 20
  const encoder = openEncoder(gpu.device, () => gpu.device.createCommandEncoder())
  assert.equal(tracer.writePlacements(new Uint32Array(25)), true)
  assert.notEqual(tracer.placements, placements)
  assert.equal(tracer.placements.size, 128)
  assert.equal(tracer.inPlaceBytes(), 128, 'the table counted in what the tracer holds')
  assert.equal(gpu.destroyed.includes(placements), false, 'the image being encoded may name it')
  assert.equal(ledger.room, limit - 128, 'its bytes given back at once')
  destroyRetired(gpu.device, encoder)
  assert.equal(gpu.destroyed.includes(placements), true)
  assert.equal(
    tracer.writePlacements(new Uint32Array(30)),
    true,
    'a table that fits is written in place',
  )
  assert.equal(tracer.inPlaceBytes(), 128)
})
