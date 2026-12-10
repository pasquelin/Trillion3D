// The engine's one device is asked under the page address's test switch of features off
// (`trillion3dGpuFeaturesOff`, `requestExplorerDevice`): a world made once the address names other
// features off does not draw on it — the one resting is given back, a device asked anew under the
// new switch —, and one made under the same switch still does.
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { engineDevices, givenBack } from './device.fixture.ts'
import { shareWorldDevice } from './sharedDevice.ts'
import { fakePage } from './fakePage.fixture.ts'

/** The page's address set to `search` for the rest of the test. */
function address(t: TestContext, search: string) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'location')
  Object.defineProperty(globalThis, 'location', { value: { search }, configurable: true })
  t.after(() =>
    had
      ? Object.defineProperty(globalThis, 'location', had)
      : Reflect.deleteProperty(globalThis, 'location'),
  )
}

test('a world made under other features off asks a device of its own; the one resting is given back', async (t) => {
  const page = fakePage(t)
  // Whatever the test says, its device given back as it ends: no later test draws on it.
  try {
    const { devices, asked, hold } = engineDevices(2)
    address(t, '')
    const first = shareWorldDevice(() => {}, hold)
    await first.ready
    first.dispose()
    assert.ok(!givenBack(devices, 0), 'resting for the next world')
    address(t, '?trillion3dGpuFeaturesOff=clip-distances')
    const second = shareWorldDevice(() => {}, hold)
    await second.ready
    assert.equal(asked.count, 2, 'asked anew under the new switch')
    assert.equal(second.gpuDevice, devices[1].device)
    assert.ok(givenBack(devices, 0), 'the one asked under the old switch given back')
    second.dispose()
  } finally {
    page.show('hidden')
  }
})

test('a world made under the same features off draws on the device resting', async (t) => {
  const page = fakePage(t)
  // Whatever the test says, its device given back as it ends: no later test draws on it.
  try {
    const { devices, asked, hold } = engineDevices(2)
    address(t, '?trillion3dGpuFeaturesOff=clip-distances')
    const first = shareWorldDevice(() => {}, hold)
    await first.ready
    first.dispose()
    const second = shareWorldDevice(() => {}, hold)
    await second.ready
    assert.equal(asked.count, 1)
    assert.equal(second.gpuDevice, devices[0].device)
    second.dispose()
  } finally {
    page.show('hidden')
  }
})
