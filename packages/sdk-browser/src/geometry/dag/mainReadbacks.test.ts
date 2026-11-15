// The main view's readback ring is admitted as every resource of the cut (`admitInto`): against
// everything the cut holds — its buffers and its record textures alike —, so a ring that would take
// the cut past its share is refused by name, whatever kind of resource holds the rest. Its slots
// are made on a face of the cut's device — a session's handle —, and a slot its destroy finds taken
// is retired where the handle's own retires go: destroyed once the image copying into it is sent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { DAG_READBACK_SLOTS } from './layout.ts'
import { createMainReadbacks } from './mainReadbacks.ts'
import { sessionHandle } from '../../gpu/core/sessionHandle.ts'
import {
  commitSubmitted,
  destroyRetired,
  openEncoder,
  submitCommands,
} from '../../gpu/core/frameRetire.ts'

const SLOT = 256,
  TEXTURES = 4096

const cutOf = (share: number, device = fakeDevice().device) => ({
  buffers: [],
  textures: [{ bytes: TEXTURES }],
  device,
  admit: () => {},
  share,
})

test('the ring fits beside the record textures, or is refused past the share', () => {
  const fits = TEXTURES + DAG_READBACK_SLOTS * SLOT
  const ring = createMainReadbacks(cutOf(fits), SLOT)
  assert.equal(ring.bytes, DAG_READBACK_SLOTS * SLOT, 'every slot made within the share')
  assert.throws(() => createMainReadbacks(cutOf(fits - 1), SLOT), /PAST_SHARE/)
})

test('a slot taken under an open image, the ring destroyed, goes once that image is sent', () => {
  const gpu = fakeDevice()
  const { device: handle } = sessionHandle(gpu.device, 'cut')
  const ring = createMainReadbacks(cutOf(Infinity, handle), SLOT)
  const image = openEncoder(handle, () => handle.createCommandEncoder())
  const slot = ring.take(undefined as never)!
  ring.destroy()
  destroyRetired(handle)
  assert.ok(!gpu.destroyed.includes(slot as never), 'kept while the image copying into it is open')
  assert.ok(submitCommands(handle, image), 'the image sent')
  commitSubmitted(image)
  destroyRetired(handle)
  assert.ok(gpu.destroyed.includes(slot as never), 'destroyed once that image is sent')
})
