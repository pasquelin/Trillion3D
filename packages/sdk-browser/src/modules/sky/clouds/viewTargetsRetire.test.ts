// A view's cloud images of another size replace those it held: each texture replaced is retired
// itself, with the bytes the ledger knows of it — given back to the room at once, destroyed once no
// image may name it —, where a wrapper of no bytes gave the ledger none back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../../gpu/core/frameRetire.ts'
import { createCloudViewGpu } from './viewTargets.ts'

test("a view's cloud images replaced are retired with their bytes", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 26 })
  const clouds = createCloudViewGpu(device)
  const before = ledger.bytes
  const first = clouds.traced({ width: 32, height: 16 }, true)
  const held = ledger.bytes - before
  assert.equal(held, first.bytes, 'the images, as they count themselves')
  const room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  clouds.traced({ width: 64, height: 32 }, true)
  // The new images take the room the old ones gave back.
  assert.equal(ledger.room, room + held - 4 * held, 'the old given back at once, the new made')
  destroyRetired(device, encoder)
  assert.equal(ledger.bytes - before, 4 * held, 'the old destroyed once no image may name them')
})

test("a view's depth range of another allocated size retires the textures it replaces", () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const { device } = gpu
  const ledger = installGpuDeviceLedger(device, { limit: () => 1 << 26 })
  const clouds = createCloudViewGpu(device)
  const allocated = { width: 64, height: 32 }
  const first = clouds.depthRange(allocated, allocated, true)
  assert.equal(clouds.depthRange({ ...allocated }, allocated, true), first, 'the same size: kept')
  const room = ledger.room
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  clouds.depthRange({ width: 128, height: 64 }, allocated, true)
  const replaced = [first.half, first.quarter!]
  const destroyed = () => replaced.filter((texture) => gpu.destroyed.includes(texture)).length
  assert.equal(destroyed(), 0, 'none destroyed while the image may name them')
  assert.equal(ledger.room, room + first.bytes - 4 * first.bytes, 'the old given back at once')
  destroyRetired(device, encoder)
  assert.equal(destroyed(), 2, 'destroyed once no image may name them')
})
