// The translucent light volume's own probe cache lets its probes go retired — given back by the
// lights' encode for an image that works no probe or by the bounce's stop (`releaseTranslucencyCache`),
// let go by its pass while its hold stays, the volume idle long enough or its shape moved
// (`retireTranslucencyCache`) —, where they were destroyed while an image held might still bind
// them; what the hold makes after is never given back with them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import {
  releaseTranslucencyCache,
  retireTranslucencyCache,
  type TranslucencyCacheHold,
} from './cacheHold.ts'

/** A hold whose probes say when they are given back, and a making under way. */
function heldCache(given: string[]) {
  return {
    probes: { dispose: () => void given.push('probes') },
    key: 'shape',
    making: {},
  } as unknown as TranslucencyCacheHold
}

test('a kept hold lets its probes go now, retired until the image encoded is submitted', () => {
  const { device } = fakeDevice()
  const given: string[] = []
  const hold = heldCache(given)
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  retireTranslucencyCache(hold, device)
  assert.deepEqual([hold.probes, hold.key, hold.making], [undefined, undefined, undefined])
  // The shape moved: the hold starts its probes again at once.
  hold.probes = { dispose: () => void given.push('next') } as never
  destroyRetired(device)
  assert.deepEqual(given, [], 'the open image may bind them')
  destroyRetired(device, encoder)
  assert.deepEqual(given, ['probes'], 'what the hold made after is kept')
})

test('the cache given back is let go whole, and with no device its probes go at once', () => {
  const given: string[] = []
  const bounce = { translucency: heldCache(given) }
  releaseTranslucencyCache(bounce, undefined)
  assert.deepEqual([bounce.translucency, given], [undefined, ['probes']])
})

// Caught: the probes wrapped in a resource of no bytes, which the ledger counts 0 given back until
// the image's submit (`room` 28, not 128).
test("the probes retired give their bytes back to the budget at once, though live till the image's submit", () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 128 })
  const made = device.createBuffer({ size: 100, usage: GPUBufferUsage.STORAGE })
  const hold = heldCache([])
  hold.probes = { bytes: 100, dispose: () => made.destroy() } as never
  const encoder = openEncoder(device, () => device.createCommandEncoder())
  releaseTranslucencyCache({ translucency: hold }, device)
  assert.deepEqual([ledger.bytes, ledger.room], [100, 128], 'live, given back')
  destroyRetired(device, encoder)
  assert.deepEqual([ledger.bytes, ledger.room], [0, 128], 'destroyed once')
})
