// A world's vehicle sounds on a page: the samples a drawing hands copied into the platform's
// `AudioBuffer` (`pageBuffer`), the one its sounds play.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PageBuffer } from '../../audio/kit.fixture.ts'
import { createWorldVehicleSounds } from './life.ts'

test("a world's vehicle sounds make the page's buffers: one channel holding the samples, at their rate", (t) => {
  const before = Reflect.get(globalThis, 'AudioBuffer')
  Reflect.set(globalThis, 'AudioBuffer', PageBuffer)
  t.after(() => {
    if (before === undefined) Reflect.deleteProperty(globalThis, 'AudioBuffer')
    else Reflect.set(globalThis, 'AudioBuffer', before)
  })
  const samples = Float32Array.of(0.25, -0.5, 1, -1, 0.125)
  const buffer = createWorldVehicleSounds().makeBuffer(samples, 44100)
  assert.ok(buffer instanceof PageBuffer, "the platform's buffer")
  assert.deepEqual([buffer.numberOfChannels, buffer.length, buffer.sampleRate], [1, 5, 44100])
  assert.deepEqual(buffer.getChannelData(0), samples)
})
