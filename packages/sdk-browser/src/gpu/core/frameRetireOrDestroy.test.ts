// Behaviour: a resource given back (`retireOrDestroy`) goes at once where there is no device, and
// through the retire list where there is one: after the encoder open at its retire settles.
import assert from 'node:assert/strict'
import test from 'node:test'
import { destroyRetired, dropSubmitted, retireOrDestroy } from './frameRetire.ts'
import { opened } from './frameRetire.fixture.ts'

test('a resource given back with no device is destroyed at once; with one, once the encoder open at its retire settles', () => {
  let destroyed = 0
  const resource = { destroy: () => void destroyed++ }
  retireOrDestroy(undefined, resource)
  assert.equal(destroyed, 1)
  const device = {} as GPUDevice
  const open = opened(device)
  retireOrDestroy(device, resource)
  destroyRetired(device)
  assert.equal(destroyed, 1, 'the open encoder may still name it')
  dropSubmitted(open)
  destroyRetired(device)
  assert.equal(destroyed, 2)
})

test('no resource given back is nothing, with or without a device', () => {
  retireOrDestroy(undefined, undefined)
  retireOrDestroy({} as GPUDevice, undefined)
})
