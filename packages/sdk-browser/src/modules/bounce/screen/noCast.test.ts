// An image that casts no screen probe tells the lighting the probes left it nothing and keeps no count
// of an image before, by the one rule the pre-light step reads where the bounce's code is absent
// (`castNoProbes`): the probes' pass where it casts none (`placeScreenProbes`, `screenProbesCast`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { screenProbeStoreOf } from '../../../lighting/bounce/screen/storeOf.ts'
import { gatherRuntime } from '../gatherRuntime.fixture.ts'
import { placeScreenProbes } from './frame.ts'

test("the probes' pass casting none: the sky light's words told once, no count kept, nothing placed", () => {
  const { device } = fakeDevice()
  const rt = gatherRuntime(device, {}, false)
  const modes: number[] = []
  Object.assign(rt.gpu, {
    deferred: { setScreenProbes: (...told: number[]) => void modes.push(told[3]!) },
  })
  const store = screenProbeStoreOf(rt)
  // A count an image before left in the store, which no image that casts none may keep as its own.
  store.metrics = { probes: 64 } as never
  assert.equal(placeScreenProbes(rt, device.createCommandEncoder()), undefined, 'nothing placed')
  assert.deepEqual(modes, [1], "the sky light's words, once")
  assert.equal(store.metrics, undefined, 'no count kept')
})
