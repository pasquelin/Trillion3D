// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { oncePerDevice, oncePerDeviceKey } from './oncePerDevice.ts'

// What a frame asks of a build made once a device — the stand-ins it binds, a program of a key — is found made, at no cost: no context
// made for the follow-up of a build that may fail, which only a call that makes the build needs.
test('a build made once a device, found made at every frame, allocates nothing; one made for a key neither', () => {
  const device = {} as GPUDevice
  const once = oncePerDevice(() => ({ made: true }))
  const keyed = oncePerDeviceKey((_device, key: string) => ({ key }))
  const made = once(device),
    madeForKey = keyed(device, 'key')
  let other = 0
  const bytes = grown(() => {
    if (once(device) !== made) other++
  }, [once])
  const keyedBytes = grown(() => {
    if (keyed(device, 'key') !== madeForKey) other++
  }, [keyed])
  assert.equal(other, 0, 'the same build at every call')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
  assert.ok(keyedBytes < SAMPLES, `${keyedBytes} bytes over ${SAMPLES} frames, by key`)
})
