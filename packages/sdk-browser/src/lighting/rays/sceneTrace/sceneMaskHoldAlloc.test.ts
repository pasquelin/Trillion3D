// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaskHold, isPending } from './sceneMaskHold.ts'
import { isReady } from './sceneMaskHold.fixture.ts'
import { NO_SCENE_MASKS } from './sceneMaskPrograms.ts'
import { NO_GATE } from '../../deferred/gatedDevice.fixture.ts'

// A pass that asks its kernels of the held set each image (the traced reflections three times an
// image) finds itself by its id then its kernel key: no name is made for the asking, and a pass
// that says nothing of its compile is given one function for it.
test("a pass's ask of its held kernels, each image, allocates nothing", () => {
  const hold = createMaskHold()
  hold.settle(NO_SCENE_MASKS, 1, undefined, NO_GATE)
  const kernel = { ready: true, pending: false }
  const make = () => kernel
  const asked = hold.use('reflection hits', 'r32uint', make, isReady, isPending)
  let other = 0
  const bytes = grown(() => {
    if (hold.use('reflection hits', 'r32uint', make, isReady, isPending) !== asked) other++
    if (hold.use('translucency', 'r32uint', make, isReady)?.kernel !== kernel) other++
  }, [hold.use])
  assert.equal(other, 0, 'the same kernels at every ask')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
