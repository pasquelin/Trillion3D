// A view's lists of blades, one a variety: made at the first ask, found again, and let go alone —
// a grass that ended — or with the view, their bytes counted out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  BLADE_LISTS_BYTES,
  bladeListsBytes,
  ensureBladeLists,
  releaseBladeLists,
  releaseBladeListsView,
} from './bladeLists.ts'

test("a variety's lists let go alone, the others kept, their bytes counted out", () => {
  const device = fakeDevice().device as unknown as GPUDevice,
    gpu = {},
    a = {},
    b = {}
  const first = ensureBladeLists(device, gpu, a, 10)
  ensureBladeLists(device, gpu, b, 10)
  assert.equal(ensureBladeLists(device, gpu, a, 10), first, 'found again')
  const both = bladeListsBytes(gpu)
  assert.ok(both >= 2 * BLADE_LISTS_BYTES)
  assert.equal(releaseBladeLists(gpu, a), true)
  assert.equal(releaseBladeLists(gpu, a), false, 'a second time, nothing')
  assert.equal(bladeListsBytes(gpu), both / 2)
  assert.notEqual(ensureBladeLists(device, gpu, a, 10), first, 'asked again, made anew')
  assert.equal(releaseBladeListsView(gpu), true)
  assert.equal(bladeListsBytes(gpu), 0)
  assert.equal(releaseBladeLists(gpu, b), false)
})
