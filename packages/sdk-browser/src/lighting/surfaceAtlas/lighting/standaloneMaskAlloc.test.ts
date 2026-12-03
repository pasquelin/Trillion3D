// The light patterns apart from the atlas are readied and uploaded at every lit image
// (`readyStandalone`, `uploadStandalone`), whether the view has any or not: the lights ready and
// the dispatches are records the state keeps and rewrites in place (`StandaloneState`), the answer
// of a view with none one shared and never written — an image makes nothing, measured as the
// optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first).
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { createStandaloneState, readyStandalone, uploadStandalone } from './standaloneMask.ts'
import { lampReady } from './standaloneMask.fixture.ts'

test('an image readies and uploads the lights apart without creating anything, with none or one ready', () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  // A view whose lights wear no function, and one with a lamp ready whose blocks stand.
  const none = {
    lights: { store: { count: 1, lightPatternCount: 0 } },
  } as unknown as WebgpuPagesRuntime
  const lit = { lights: { store: { count: 1 } } } as unknown as WebgpuPagesRuntime
  const [idle, busy] = [createStandaloneState(device), createStandaloneState(device)]
  const ready = lampReady()
  let passes = 0
  const image = () => {
    const apart = readyStandalone(idle, none, device, 'colour', 8)
    passes += uploadStandalone(idle, none, device, apart.ready).passes.length
    passes += uploadStandalone(busy, lit, device, ready).passes.length
  }
  image()
  assert.equal(passes, 1, 'the lamp dispatched, none for the view without')
  const bytes = grown(image, [image, readyStandalone, uploadStandalone]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
