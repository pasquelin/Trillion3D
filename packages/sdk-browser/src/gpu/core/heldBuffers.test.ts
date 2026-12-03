// A grown buffer follows the engine's one growth rule for a buffer the CPU grows (`sizedBuffer`):
// the first ask exactly, then twice the held size at least. The outgrown one is retired, destroyed
// after the frame's submit; a growth refused keeps it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { heldBuffers } from './heldBuffers.ts'
import { destroyRetired } from './frameRetire.ts'
import { gpuDeviceLedgerOf, installGpuDeviceLedger } from './deviceLedger.ts'
import { namesNoSession, sessionHandle } from './sessionHandle.ts'

test('a grown buffer is made at the size asked, then at twice the held size at least', () => {
  const { device } = fakeDevice()
  const held = heldBuffers()
  const grow = (size: number) => held.grow(device, 'grown', size, GPUBufferUsage.STORAGE).size
  assert.equal(grow(12), 12, 'the first ask, exactly: no power of two padding')
  assert.equal(grow(13), 24, 'a slightly larger ask doubles')
  assert.equal(grow(100), 100, 'an ask past twice the held size is taken as it is')
})

test('a grown buffer is kept while it holds the size asked', () => {
  const { device } = fakeDevice()
  const held = heldBuffers()
  const first = held.grow(device, 'kept', 8, GPUBufferUsage.STORAGE)
  assert.equal(held.grow(device, 'kept', 8, GPUBufferUsage.STORAGE), first)
  assert.equal(held.grow(device, 'kept', 4, GPUBufferUsage.STORAGE), first)
  assert.equal(held.grow(device, 'kept', 9, GPUBufferUsage.STORAGE).size, 16)
})

test('an outgrown buffer lives until the frame is submitted, and a refused growth keeps it', () => {
  const { device, destroyed, fences } = fakeDevice()
  const held = heldBuffers()
  const first = held.grow(device, 'grown', 8, GPUBufferUsage.STORAGE)
  const create = device.createBuffer.bind(device)
  device.createBuffer = () => {
    throw new Error('GPU_BUDGET_EXCEEDED')
  }
  assert.throws(() => held.grow(device, 'grown', 64, GPUBufferUsage.STORAGE), /GPU_BUDGET/)
  assert.equal(held.grow(device, 'grown', 8, GPUBufferUsage.STORAGE), first, 'refused: still held')
  device.createBuffer = create
  const second = held.grow(device, 'grown', 64, GPUBufferUsage.STORAGE)
  assert.notEqual(second, first)
  assert.ok(!destroyed.includes(first), 'the image encoded may still name it')
  assert.equal(fences(), 0, 'no promise per buffer')
  destroyRetired(device)
  assert.ok(destroyed.includes(first), 'destroyed once the frame is submitted')
})

// A buffer is held by design only while it sits in the hold: one taken out and never given back is
// its taker's, which a session's sweep names forgotten.
test('a buffer taken out of the hold and never given back is named forgotten by the sweep', () => {
  const gpu = fakeDevice()
  installGpuDeviceLedger(gpu.device, { counts: namesNoSession })
  const handle = sessionHandle(gpu.device, '@t3d:4')
  const session = installGpuDeviceLedger(handle.device, { base: gpuDeviceLedgerOf(gpu.device)! })
  const { device } = handle,
    hold = heldBuffers(),
    usage = GPUBufferUsage.COPY_DST
  hold.give(device, 'lent', hold.take(device, 'lent', 8, usage))
  const lent = hold.take(device, 'lent', 8, usage)
  hold.take(device, 'made', 16, usage)
  hold.give(device, 'kept', hold.take(device, 'kept', 32, usage))
  assert.equal(hold.take(device, 'lent', 8, usage) === lent, false, 'lent once, out of the hold')
  handle.release()
  const forgotten = session.sweep().map(({ label }) => label)
  assert.deepEqual(forgotten.sort(), ['lent', 'lent', 'made'], 'the kept one is no leak')
})
