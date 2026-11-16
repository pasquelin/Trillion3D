// A view's cloud images and depth range are asked at every image that draws the clouds: an ask of
// the size and the kind held is compared by number and returns what is held, nothing made — no key
// written as text — measured as the optimiser compiles it, escape analysis off, on a process of its
// own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createCloudViewGpu } from './viewTargets.ts'

test('an image asking the cloud images and depth range it held makes nothing', () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const clouds = createCloudViewGpu(device)
  const size = { width: 32, height: 16 }
  const allocated = { width: 64, height: 32 }
  const traced = clouds.traced(size, true)
  const range = clouds.depthRange(allocated, allocated, true)
  let same = 0
  const image = () => {
    if (clouds.traced(size, true) === traced) same++
    if (clouds.depthRange(allocated, allocated, true) === range) same++
    clouds.reconstructed(0, size, false)
  }
  const bytes = grown(image, [image]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
  assert.ok(same > 0, 'what was held returned')
})
