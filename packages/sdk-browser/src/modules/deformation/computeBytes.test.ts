// The deformation stage's compute declares what it holds (`bytes`): its image records and its bank
// pass's buffers, the banks' floats and table among them once made, so its retire at rest
// (`retireDisposable`, `rest.ts`) gives back to the ledger exactly what the device made for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder, retireDisposable } from '../../gpu/core/frameRetire.ts'
import { createDeformationCompute } from './compute.ts'

test("the compute's bytes are those the device made for it, given back at its retire", async () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 20 })
  const compute = await createDeformationCompute(device)
  assert.ok(compute.bytes > 0)
  assert.equal(compute.bytes, ledger.bytes, 'its records, counted as made')
  // A track posed: the bank pass makes the banks' floats and the tracks' table.
  const positions = device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE })
  const buffers = Array.from({ length: 6 }, () => positions)
  const tracks = {
    count: 1,
    interpolate: false,
    revision: 1,
    pool: () => new Float32Array(24),
    table: new Uint32Array(8),
  }
  const made = compute.bytes
  compute.encode(device.createCommandEncoder(), buffers, 1, undefined, { tracks, base: 0 } as never)
  assert.equal(compute.bytes, made + 24 * 4 + 8 * 4, 'the banks and the table counted')
  assert.equal(compute.bytes, ledger.bytes - positions.size, 'every buffer it made, and no other')
  const room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  retireDisposable(device, compute)
  assert.equal(ledger.room - room, compute.bytes, 'every byte given back to the room at once')
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes, positions.size, 'only the pool the test made is left')
})
