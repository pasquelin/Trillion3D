// The kernel's transform is made in the frame's encoder and kept while nothing it depends on moves:
// kept once that frame is submitted (`commitOnSubmit`). A frame dropped made nothing, and the next
// image makes it again — where the transform was recorded as it was encoded, the bloom read a buffer
// never written until the kernel or the plan moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { BloomKernelImage } from '../../../../../../sdk-core/src/contracts/bloomConvolutionOptions.ts'
import { commitSubmitted, dropSubmitted } from '../../../../gpu/core/frameRetire.ts'
import { createSpectrumSlot } from './kernelHeld.ts'
import type { KernelStats } from './kernelStats.ts'
import type { ConvolutionPlan } from './plan.ts'

test('a kernel’s transform a frame dropped was making is made again by the next image, kept once an image submitted made it', () => {
  const { device } = fakeDevice()
  const slot = createSpectrumSlot(device)
  const image = {} as BloomKernelImage,
    plan = { key: 'plan' } as ConvolutionPlan,
    stats = {} as KernelStats
  const making = (encoder: GPUCommandEncoder) =>
    slot.keep(encoder, image, plan, slot.bufferOf(64), stats, 1)
  const dropped = device.createCommandEncoder()
  making(dropped)
  assert.equal(slot.holds(image, plan), true, 'read by the passes after it in its encoder')
  dropSubmitted(dropped)
  assert.equal(slot.holds(image, plan), false, 'never made: made again')
  const next = device.createCommandEncoder()
  making(next)
  device.queue.submit([next.finish()])
  commitSubmitted(next)
  assert.equal(slot.holds(image, plan), true, 'made: kept')
  const dark = { key: 'dark' } as ConvolutionPlan
  slot.keep(undefined, image, dark, undefined, stats, 0)
  assert.equal(slot.holds(image, dark), true, 'a kernel with no light: nothing to make')
})
