// A sound's time is kept on the audio clock: the world's pause — the listener's or its clock's —
// holds it where it stands and its pace — the listener's times the clock's dilation — scales it, the
// `ui` sounds aside; a seek lands on the exact offset; a fade out stops it; a
// sound reads its world's clock, what a sequence player's track measures a drift on.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { seconds, type FakeContext } from './fakeAudio.fixture.ts'

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

/** The sources made for `sound`'s buffer, the last the one that plays now. */
const sourcesOf = (context: FakeContext, sound: Sound) =>
  context.sources.filter((source) => source.buffer === sound.buffer)
const live = (context: FakeContext, sound: Sound) =>
  context.playing().filter((source) => source.buffer === sound.buffer)

/** A world playing `sounds`, its context and the audio time they started at. */
async function playing(...sounds: Sound[]) {
  const world = audioWorld()
  for (const sound of sounds) world.add(sound)
  await world.settled()
  const context = await pageContext()
  return { world, context, start: context.currentTime }
}

test("the world's pause holds its sounds where they stand, the ui ones playing on", async () => {
  const music = object.sound(seconds(10), { attenuation: null })
  const click = object.sound(seconds(10), { attenuation: null, ui: true })
  const { world, context, start } = await playing(music, click)
  context.currentTime = start + 1.5
  world.listener.paused = true
  assert.equal(live(context, music).length, 0, 'the music is held')
  assert.equal(live(context, click).length, 1, 'the click plays on')
  context.currentTime = start + 4
  close(music.time, 1.5, 'held where it stood')
  close(click.time, 4, 'the click went on')
  world.listener.paused = false
  const [resumed] = live(context, music)
  assert.deepEqual(resumed.started, [start + 4, 1.5], 'resumed on the sample it left')
})

test('the pace slows every sound and the clock, its pitch with it, but the ui ones', async () => {
  const music = object.sound(seconds(10), { attenuation: null })
  const click = object.sound(seconds(10), { attenuation: null, ui: true })
  const { world, context, start } = await playing(music, click)
  const clock = world.listener.time
  world.listener.timeScale = 0.5
  assert.equal(live(context, music)[0].playbackRate.value, 0.5)
  assert.equal(live(context, click)[0].playbackRate.value, 1)
  context.currentTime = start + 2
  close(music.time, 1, 'half the time lived')
  close(world.listener.time - clock, 1, 'the clock at half pace')
  world.listener.timeScale = 0
  assert.equal(live(context, music).length, 0, 'a pace of 0 stands still')
})

test('a seek lands on the exact offset now, a play at an offset wraps a loop', async () => {
  const sound = object.sound(seconds(4), { loop: true })
  const { context, start } = await playing(sound)
  context.currentTime = start + 1
  sound.seek(2.5)
  const sources = sourcesOf(context, sound)
  assert.equal(sources[0].stopped, true)
  assert.deepEqual(sources[1].started, [start + 1, 2.5])
  close(sound.time, 2.5, 'its time is the offset at once')
  sound.play(9)
  assert.deepEqual(live(context, sound)[0].started, [start + 1, 1])
})

test("a sound's pause holds it, its pitch paces it, both written at once", async () => {
  const sound = object.sound(seconds(6), { loop: true })
  const { context, start } = await playing(sound)
  sound.pitch = 2
  assert.equal(live(context, sound)[0].playbackRate.value, 2)
  context.currentTime = start + 1
  sound.paused = true
  assert.equal(live(context, sound).length, 0)
  context.currentTime = start + 3
  close(sound.time, 2, 'held at two seconds of buffer')
  sound.paused = false
  assert.deepEqual(live(context, sound)[0].started, [start + 3, 2])
})

test('a fade in starts silent, a fade out stops the sound once it ran out', async () => {
  const sound = object.sound(seconds(10), { loop: true, autoplay: false })
  const { world, context, start } = await playing(sound)
  sound.fadeIn(2, 0.8)
  await world.settled() // the world's first sound: its sound is made once the family is there
  const fader = (
    sound._voice as unknown as { fader: { gain: { calls: { kind: string; value: number }[] } } }
  ).fader
  assert.deepEqual(fader.gain.calls.at(-1), { kind: 'ramp', value: 0.8, at: start + 2 })
  sound.fadeOut(1)
  world.frame()
  assert.equal(sound.playing, true, 'playing while it fades')
  assert.equal(live(context, sound).length, 1, 'heard while it fades, never held silent for it')
  context.currentTime = start + 1.5
  world.frame()
  assert.equal(sound.playing, false)
  assert.equal(live(context, sound).length, 0)
})

test('a loop turned off while it plays goes on from where it stands to its end', async () => {
  const sound = object.sound(seconds(2), { loop: true, attenuation: null })
  const { context, start } = await playing(sound)
  context.currentTime = start + 6.5
  sound.loop = false
  close(sound.time, 0.5, 'half a second into its fourth lap')
  sound.paused = true
  sound.paused = false
  assert.equal(sound.playing, true, 'still playing')
  const [resumed] = live(context, sound)
  close(resumed.started![1], 0.5, 'resumed where it stood')
  assert.equal(resumed.loop, false)
})

test("the world clock's pause holds the sounds and the sound clock, the ui ones playing on", async () => {
  const music = object.sound(seconds(10), { attenuation: null })
  const click = object.sound(seconds(10), { attenuation: null, ui: true })
  const { world, context, start } = await playing(music, click)
  context.currentTime = start + 1.5
  const clock = world.listener.time
  world.clock.paused = true
  assert.equal(live(context, music).length, 0, 'the music is held')
  assert.equal(live(context, click).length, 1, 'the click plays on')
  context.currentTime = start + 4
  close(music.time, 1.5, 'held where it stood')
  close(world.listener.time, clock, 'the sound clock stands')
  assert.equal(world.listener.paused, false, 'the listener’s own pause untouched')
  world.clock.paused = false
  const [resumed] = live(context, music)
  assert.deepEqual(resumed.started, [start + 4, 1.5], 'resumed on the sample it left')
})

test("the world clock's dilation paces the sounds, their pitch and the clock, times the listener's", async () => {
  const music = object.sound(seconds(10), { attenuation: null })
  const click = object.sound(seconds(10), { attenuation: null, ui: true })
  const { world, context, start } = await playing(music, click)
  const clock = world.listener.time
  world.clock.timeDilation = 0.5
  assert.equal(live(context, music)[0].playbackRate.value, 0.5)
  assert.equal(live(context, click)[0].playbackRate.value, 1, 'a ui sound at its own pace')
  world.listener.timeScale = 0.5
  assert.equal(live(context, music)[0].playbackRate.value, 0.25, 'the two paces multiplied')
  context.currentTime = start + 4
  close(music.time, 1, 'a quarter of the time lived')
  close(world.listener.time - clock, 1, 'the clock at a quarter of its pace')
})

test("the world's clock holds a pause and a pace set before its first sound", async () => {
  const world = audioWorld()
  world.listener.paused = true
  world.listener.timeScale = 0.5
  world.add(object.sound(seconds(10), { attenuation: null, ui: true }))
  await world.settled()
  const context = await pageContext()
  const before = world.listener.time
  context.currentTime += 3
  assert.equal(world.listener.time, before, 'paused from the first')
  world.listener.paused = false
  context.currentTime += 2
  close(world.listener.time - before, 1, 'at half pace')
})

test("a sound reads its world's clock at the clock's pace whatever its pitch, 0 out of every world", async () => {
  const music = object.sound(seconds(10), { attenuation: null, pitch: 1.5 })
  assert.equal(music.clock, 0, 'out of every world')
  const { world, context, start } = await playing(music)
  const at = music.clock
  context.currentTime = start + 2
  close(music.clock - at, 2, 'two seconds of the clock')
  close(music.clock, world.listener.time, 'the world’s')
  close(music.time, 3, 'three of its buffer')
})
