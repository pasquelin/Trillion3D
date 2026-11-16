// The bloom's resize, which every image the bloom is in the chain runs (`createHdrStage.encode`,
// `targets.ensure`, `resizeKinds`), holds its sets with the maker the bloom made once
// (`createWebgpuBloom`, `keepBlooms`) — where each call made a closure to hand `keepBlooms`, an
// image a closure, the steady chain making no set with it. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): a closure
// made a call weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createWebgpuBloom } from './webgpuBloom.ts'

test('the bloom’s resize at a steady size and count allocates nothing', async () => {
  const device = fakeDevice().device as unknown as GPUDevice
  const bloom = await createWebgpuBloom(device)
  bloom.resize(640, 360, 2)
  let other = 0
  const bytes = grown(() => {
    bloom.resize(640, 360, 2)
    if (bloom.blend !== undefined) other++
  }, [bloom.resize])
  assert.equal(other, 0, 'no glow left to the composition by a resize')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  bloom.dispose()
})
