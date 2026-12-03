// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compiledOrSwapped, followLanding, noteFirstImage } from './compileLedger.ts'
import { NO_GATE } from './gatedDevice.fixture.ts'

test('a program refused and waiting for its retry, asked at every frame’s entry after the first image, allocates nothing', () => {
  const device = {} as GPUDevice
  noteFirstImage(device)
  // Neither compiled nor compiling: the device refused its compile, and its retry waits on a timer.
  const refused = {
    ready: false,
    pending: false,
    prepare: () => Promise.resolve(),
    ask() {},
    start() {},
  }
  let compiled = 0
  const bytes = grown(() => {
    if (compiledOrSwapped(device, refused, NO_GATE, 1)) compiled++
  }, [compiledOrSwapped, followLanding])
  assert.equal(compiled, 0, 'drawn without it at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
