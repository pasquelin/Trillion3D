// The baked light module's stop: a world's word followed by its open session, and the lightmap
// retired whole (or disposed at once after a device loss) when the module stops.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { HeldAllocation } from '../../gpu/core/deviceLedger.ts'
import { followBakedLight } from './frame.ts'
import { visualizeStateOf } from './visualizeState.ts'
import { openedOffFollowed, wordFollowed } from '../../session/world/slotWorld.fixture.ts'
import { retiredBytesGivenBack } from '../../gpu/core/frameRetire.fixture.ts'

test("a world's word on the baked light has its open session follow it, no other module's release", (t) =>
  wordFollowed(t, 'bakedLight'))

test('a session opened while the baked light is off and held nothing is asked no image', (t) =>
  openedOffFollowed(t, 'bakedLight'))

/** A runtime the baked light module was just stopped for, holding `lightmap` on `device`. */
const stoppedHolding = (device: GPUDevice | undefined, lightmap: HeldAllocation) =>
  ({
    context: { bakedLightGate: { drawn: false } },
    gpu: { device },
    bakedLightVolume: { gpu: lightmap },
  }) as never

// Caught: the lightmap wrapped in a resource of no bytes, which the ledger counts 0 given back
// until the image's submit (`room` 28, not 128).
test('the stop retires the lightmap whole, its bytes given back to the budget at once, destroyed once the image settled', () =>
  retiredBytesGivenBack((device, lightmap) =>
    assert.equal(followBakedLight(stoppedHolding(device, lightmap)), true),
  ))

// Caught: the stop that returned early with no device, leaving the lightmap undisposed — its cells'
// reads under way never aborted, its data kept for the session — and the spheres' block standing.
test('a stop after the device was lost disposes the lightmap and the spheres at once', () => {
  const { device, destroyed } = fakeDevice()
  const disposed = { count: 0 }
  const rt = stoppedHolding(undefined, { bytes: 64, dispose: () => void disposed.count++ })
  const { buffer } = visualizeStateOf(rt, device).block
  assert.equal(followBakedLight(rt), true)
  assert.equal(disposed.count, 1, 'the lightmap disposed')
  assert.equal(destroyed.includes(buffer), true, "the spheres' block destroyed")
})
