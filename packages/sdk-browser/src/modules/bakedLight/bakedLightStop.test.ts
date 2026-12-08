// The baked light module's stop: a world's word followed by its open session, and the lightmap
// retired whole (or disposed at once after a device loss) when the module stops.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { followBakedLight } from './frame.ts'
import { visualizeStateOf } from './visualizeState.ts'
import { openedOffFollowed, wordFollowed } from '../../session/world/slotWorld.fixture.ts'

test("a world's word on the baked light has its open session follow it, no other module's release", (t) =>
  wordFollowed(t, 'bakedLight'))

test('a session opened while the baked light is off and held nothing is asked no image', (t) =>
  openedOffFollowed(t, 'bakedLight'))

/** A runtime the baked light module was just stopped for, holding a lightmap of `bytes` on `device`
 *  whose dispose counts on `disposed` and runs `then`. */
const stoppedHolding = (
  device: GPUDevice | undefined,
  disposed: { count: number },
  bytes = 64,
  then = () => {},
) =>
  ({
    context: { bakedLightGate: { drawn: false } },
    gpu: { device },
    bakedLightVolume: { gpu: { bytes, dispose: () => (disposed.count++, then()) } },
  }) as never

// Caught: the lightmap wrapped in a resource of no bytes, which the ledger counts 0 given back
// until the image's submit (`room` 28, not 128).
test('the stop retires the lightmap whole, its bytes given back to the budget at once, destroyed once the image settled', () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 128 })
  const made = device.createBuffer({ size: 100, usage: GPUBufferUsage.STORAGE })
  const disposed = { count: 0 }
  const image = openEncoder(device, () => device.createCommandEncoder())
  assert.equal(followBakedLight(stoppedHolding(device, disposed, 100, () => made.destroy())), true)
  assert.deepEqual([ledger.bytes, ledger.room, disposed.count], [100, 128, 0], 'live, given back')
  destroyRetired(device, image)
  assert.deepEqual([ledger.bytes, ledger.room, disposed.count], [0, 128, 1], 'destroyed once')
})

// Caught: the stop that returned early with no device, leaving the lightmap undisposed — its cells'
// reads under way never aborted, its data kept for the session — and the spheres' block standing.
test('a stop after the device was lost disposes the lightmap and the spheres at once', () => {
  const { device, destroyed } = fakeDevice()
  const disposed = { count: 0 }
  const rt = stoppedHolding(undefined, disposed)
  const { buffer } = visualizeStateOf(rt, device).block
  assert.equal(followBakedLight(rt), true)
  assert.equal(disposed.count, 1, 'the lightmap disposed')
  assert.equal(destroyed.includes(buffer), true, "the spheres' block destroyed")
})
