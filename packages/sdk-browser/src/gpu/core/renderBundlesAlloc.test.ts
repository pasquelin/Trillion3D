// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { RenderBundles, type RecordBundle } from './renderBundles.ts'

// A frame whose key is held replays its bundle allocating nothing: the key is written over the last
// frame's in place, word by word, where it was emptied by `length = 0`, which gave its store back,
// and the frame's words made one at each frame.

const LAYOUT: GPURenderBundleEncoderDescriptor = { label: 'stream', colorFormats: ['r32uint'] }

test('a frame whose key is held replays its bundle allocating nothing', () => {
  const { device, bundles } = fakeDevice()
  const stream = new RenderBundles(2)
  const words = Array.from({ length: 12 }, (_, at) => ({ at }))
  let executed = 0
  const pass = {
    executeBundles() {
      executed++
    },
  } as unknown as GPURenderPassEncoder
  const record: RecordBundle = () => 'walked'
  const frame = () => {
    const key = stream.keyed(LAYOUT)
    for (let at = 0; at < words.length; at++) key.word(words[at])
    return stream.execute(pass, device, record)
  }
  assert.equal(frame(), 'walked')
  let other = 0
  const bytes = grown(() => {
    if (frame() !== 'walked') other++
  }, [frame])
  assert.equal(other, 0, 'the note of the one recording at every frame')
  assert.equal(bundles.length, 1, 'recorded once')
  assert.ok(executed > SAMPLES, 'executed at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
