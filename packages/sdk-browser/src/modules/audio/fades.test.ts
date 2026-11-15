// A fade goes from where the fader stands, a fade asked during another included; a sound made again
// in place — its buffer swapped, its placing turned on or off — keeps its slot in its group and
// carries its fade on.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { seconds } from './fakeAudio.fixture.ts'

type Call = { kind: string; value: number; at: number }
const faderCalls = (sound: Sound) =>
  (sound._voice as unknown as { fader: { gain: { calls: Call[] } } }).fader.gain.calls
const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

/** A world holding `sound`, which waits for a start, and the audio time then. */
async function waiting(sound: Sound) {
  const world = audioWorld()
  world.add(sound)
  world.add(object.sound(seconds(10), { loop: true, attenuation: null })) // the world's sound made
  await world.settled()
  const context = await pageContext()
  return { world, context, start: context.currentTime }
}

test('a fade out asked during a fade in starts where the fade in stands', async () => {
  const sound = object.sound(seconds(10), { loop: true, autoplay: false })
  const { context, start } = await waiting(sound)
  sound.fadeIn(4)
  context.currentTime = start + 1
  sound.fadeOut(2)
  const [set, ramp] = faderCalls(sound).slice(-2)
  assert.equal(set.kind, 'set')
  close(set.value, 0.25, 'a quarter of the way in')
  assert.deepEqual(ramp, { kind: 'ramp', value: 0, at: start + 3 })
  context.currentTime = start + 2
  sound.adjustVolume(1, 1)
  close(faderCalls(sound).at(-2)!.value, 0.125, 'half way out')
})

test('a buffer swapped keeps the sound in its group, its fade carried on', async () => {
  const group = { maxCount: 4, retriggerTime: 2 }
  const sound = object.sound(seconds(10), { loop: true, autoplay: false, concurrency: group })
  const { context, start } = await waiting(sound)
  sound.fadeIn(4)
  context.currentTime = start + 1
  sound.buffer = seconds(8)
  assert.equal(sound.playing, true, 'not refused by its group’s retrigger time')
  const [set, ramp] = faderCalls(sound).slice(-2)
  close(set.value, 0.25, 'where the fade in stood')
  assert.deepEqual(ramp, { kind: 'ramp', value: 1, at: start + 4 })
  const playing = context.playing().filter((source) => source.buffer === sound.buffer)
  assert.deepEqual(playing[0].started, [start + 1, 0], 'the new buffer from its start')
})

test('a sound placed no longer goes on where it stood, its fade out carried to its stop', async () => {
  const sound = object.sound(seconds(10), { loop: true })
  const { world, context, start } = await waiting(sound)
  context.currentTime = start + 1
  sound.fadeOut(2)
  context.currentTime = start + 2
  sound.attenuation = { spatialize: false }
  const voice = sound._voice as unknown as { panner: unknown }
  assert.equal(voice.panner, null)
  close(sound.time, 2, 'two seconds in')
  close(faderCalls(sound).at(-2)!.value, 0.5, 'half way out')
  context.currentTime = start + 3.1
  world.frame()
  assert.equal(sound.playing, false, 'stopped where its fade out ran out')
})
