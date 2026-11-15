// What the audio module's stop keeps of a sound, and what its start makes of it: a grouped sound
// plays again on the new context; a fade under way goes on to its target; a sound taken out of the
// scene while off holds no start.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { pageContext } from './audioWorld.fixture.ts'
import { handTimers, noContext, startsOf, worldOf } from './audioModule.fixture.ts'
import { seconds } from './fakeAudio.fixture.ts'

test('a grouped sound playing at a stop plays again at the start, on the new context’s clock', async (t) => {
  await noContext()
  const world = worldOf(t)
  const first = await pageContext()
  first.currentTime = 120 // the group's start is dated two minutes into the first context
  const hum = object.sound(seconds(4), { loop: true, concurrency: { maxCount: 4 } })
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
