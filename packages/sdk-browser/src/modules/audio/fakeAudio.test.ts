// The tests' stand-in audio buffer copies samples as the platform's does: from the frame asked,
// what passes the buffer's end left out, the other channels untouched.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeBuffer, PageBuffer } from './fakeAudio.fixture.ts'

test('a copy at an offset lands from that frame on, the frames before it left at zero', () => {
  const buffer = new FakeBuffer(1, 4, 48000)
  buffer.copyToChannel(Float32Array.of(0.5, -1), 0, 2)
  assert.deepEqual([...buffer.getChannelData(0)], [0, 0, 0.5, -1])
})

test('what passes the end is left out, and an offset past the end copies nothing', () => {
  const buffer = new FakeBuffer(1, 4, 48000)
  buffer.copyToChannel(Float32Array.of(0.5, 0.25, -1), 0, 2)
  assert.deepEqual([...buffer.getChannelData(0)], [0, 0, 0.5, 0.25])
  buffer.copyToChannel(Float32Array.of(1, 1), 0, 9)
  assert.deepEqual([...buffer.getChannelData(0)], [0, 0, 0.5, 0.25])
})

test('a copy into one channel leaves the other untouched', () => {
  const buffer = new PageBuffer({ numberOfChannels: 2, length: 3, sampleRate: 48000 })
  buffer.copyToChannel(Float32Array.of(1, -1, 0.5), 1)
  assert.deepEqual([...buffer.getChannelData(0)], [0, 0, 0])
  assert.deepEqual([...buffer.getChannelData(1)], [1, -1, 0.5])
})
