// What the audio module's stop keeps of a sound, and what its start makes of it: a grouped sound
// plays again on the new context; a fade under way goes on to its target; a sound taken out of the
// scene while off holds no start; a volume adjusted while off is the start's. A world's first sound
// asks the audio's code and the page's audio at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { families } from '../../session/host/families.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { pageContext } from './audioWorld.fixture.ts'
import { noContext, startsOf, worldOf } from './audioModule.fixture.ts'
import { handTimers } from '../../lighting/deferred/fullscreen.fixture.ts'
import { seconds } from './fakeAudio.fixture.ts'

test('a grouped sound playing at a stop plays again at the start, on the new context’s clock', async (t) => {
  await noContext()
  const world = worldOf(t)
  const first = await pageContext()
  first.currentTime = 120 // the group's start is dated two minutes into the first context
  const group = { maxCount: 4 }
  const hum = object.sound(seconds(4), { loop: true, concurrency: group })
  world.add(hum)
  await world.settled()
  const tick = handTimers(t)
  world.modules.page.set('audio', false)
  tick(100)
  assert.equal(first.state, 'closed')
  world.modules.page.set('audio', true)
  await world.settled()
  const next = await pageContext()
  assert.notEqual(next, first, 'a new context, its clock from 0')
  assert.deepEqual([hum.playing, startsOf(next, hum)], [true, [0]], 'not refused by its group')
  // A new sound of the group starts on the new clock: the closed context's starts date nothing.
  const bell = object.sound(seconds(4), { loop: true, concurrency: group })
  world.add(bell)
  await world.settled()
  assert.deepEqual([bell.playing, startsOf(next, bell)], [true, [0]], 'a new start of the group')
})

type Call = { kind: string; value: number; at: number }
/** The gain of the fader `sound`'s voice plays through: its value and its writes. */
const faderOf = (sound: Sound) =>
  (sound._voice as unknown as { fader: { gain: { value: number; calls: Call[] } } }).fader.gain
const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

test('a fade under way at the stop goes on at the start from where it stood to its target', async (t) => {
  const world = worldOf(t)
  const hum = object.sound(seconds(10), { loop: true, autoplay: false })
  world.add(hum)
  hum.fadeIn(4, 1)
  await world.settled()
  world.frame(1)
  world.modules.page.set('audio', false)
  world.modules.page.set('audio', true)
  await world.settled()
  const now = (await pageContext()).currentTime
  const [set, ramp] = faderOf(hum).calls.slice(-2)
  assert.deepEqual([set?.kind, ramp?.kind], ['set', 'ramp'], 'a ramp, not a level held')
  close(set.value, 0.25, 'a quarter of the way in')
  close(ramp.value, 1, 'to the fade in’s level')
  close(ramp.at, now + 3, 'over the three seconds left')
})

test('a sound taken out of the scene while off holds no start: added back, it starts anew', async (t) => {
  const world = worldOf(t)
  const hum = object.sound(seconds(4), { loop: true })
  world.add(hum)
  await world.settled()
  const context = await pageContext()
  world.frame(1)
  handTimers(t)
  world.modules.page.set('audio', false)
  world.scene.remove(hum)
  assert.deepEqual([hum.playing, hum.time], [false, 0], 'out of every world, nothing plays')
  world.add(hum)
  world.modules.page.set('audio', true)
  await world.settled()
  assert.deepEqual(startsOf(context, hum), [0, 0], 'from its beginning, as it entered the world')
})

test('a volume adjusted while off is heard from the start, at once or eased from the kept level', async (t) => {
  const world = worldOf(t)
  const [music, hum] = [0, 1].map(() => object.sound(seconds(4), { loop: true }))
  world.add(music, hum)
  await world.settled()
  world.modules.page.set('audio', false)
  music.adjustVolume(0, 0.1)
  hum.adjustVolume(2, 0.5)
  world.modules.page.set('audio', true)
  await world.settled()
  const now = (await pageContext()).currentTime
  close(faderOf(music).value, 0.1, 'the music at its new level')
  const [set, ramp] = faderOf(hum).calls.slice(-2)
  assert.deepEqual([set?.kind, ramp?.kind], ['set', 'ramp'])
  close(set.value, 1, 'the hum from the level it was kept at')
  close(ramp.value, 0.5, 'to the level asked')
  close(ramp.at, now + 2, 'over the seconds asked')
})

test('a world’s first sound asks the audio’s code and the page’s audio at once: one round trip', async (t) => {
  const world = worldOf(t)
  const code = t.mock.method(families.audio, 'load')
  const page = t.mock.method(families.pageAudio, 'load')
  world.add(object.sound(seconds(4), { loop: true }))
  assert.deepEqual(
    [code.mock.callCount(), page.mock.callCount()],
    [1, 1],
    'both, before either came',
  )
  await world.settled()
})

test('sounds of a group kept at the stop all go on at the start: no retrigger of their group', async (t) => {
  const world = worldOf(t)
  const group = { retriggerTime: 0.1 }
  const grouped = () => object.sound(seconds(4), { loop: true, concurrency: group })
  const [first, second, third] = [grouped(), grouped(), grouped()]
  world.add(first)
  await world.settled()
  world.frame(0.5)
  world.add(second)
  assert.equal(second.playing, true, 'past the retrigger time, it starts')
  world.modules.page.set('audio', false)
  world.modules.page.set('audio', true)
  await world.settled()
  assert.deepEqual([first.playing, second.playing], [true, true], 'both go on')
  world.modules.page.set('audio', false)
  world.frame(0.5) // the page's context, still open, runs on
  world.modules.page.set('audio', true)
  await world.settled()
  world.add(third)
  assert.deepEqual(
    [first.playing, second.playing, third.playing],
    [true, true, true],
    'what went on dated no start of the group: the last is the second’s, half a second ago',
  )
})
