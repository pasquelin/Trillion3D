// What the audio module's stop keeps of a sound, and what its start makes of it: a grouped sound
// plays again on the new context.
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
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
