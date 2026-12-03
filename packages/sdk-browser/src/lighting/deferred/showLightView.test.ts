// A view of a lighting term draws beauty's lit image first, then its term, in one encoder: the
// term's word of the view uniform is copied in the encoder between them (`showLightView`), since a
// word the queue writes is the one every draw of the encoder reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeferredView } from './view.ts'
import { VIEW_LAYOUT } from './worldAtWgsl.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

const WORD = VIEW_LAYOUT.at.views

test('a term shown from a point of the encoder on is one word copied there, the next image’s 0 written again', () => {
  const gpu = fakeDevice()
  const view = createDeferredView(gpu.device)
  const encoder = gpu.device.createCommandEncoder()
  const words = () =>
    gpu.writes.filter((write) => write.buffer === view.buffer && write.offset === WORD * 4)
  view.writeLightView(0)
  assert.equal(words().length, 0, '0 as made')
  view.showLightView(encoder, 3)
  const copy = gpu.copies.at(-1)!
  assert.deepEqual(
    [copy.to, copy.toOffset, copy.size, copy.fromOffset],
    [view.buffer, WORD * 4, 4, 3 * 4],
  )
  // The words it copies from: each term at its own word, written once.
  const codes = gpu.writes.find((write) => write.buffer === copy.from)!
  assert.deepEqual([...new Float32Array(codes.data as ArrayLike<number>)], [0, 1, 2, 3, 4, 5])
  // The uniform holds 3 once the encoder is submitted: the next image's beauty writes 0 again.
  view.writeLightView(0)
  assert.equal(words().length, 1)
  assert.throws(() => view.showLightView(encoder, 6), RangeError)
})
