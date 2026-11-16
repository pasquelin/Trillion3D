// Two worlds of one page each play the sounds standing in them: a sound asked in one and moved to the
// other before the audio family arrived plays in the second alone.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { seconds } from './fakeAudio.fixture.ts'

test('a sound moved to another world before the family arrived plays in that one alone', async () => {
  const [first, second] = [audioWorld(), audioWorld()]
  const sound = object.sound(seconds(4), { loop: true, autoplay: false })
  first.add(sound)
  sound.play()
  second.add(sound)
  await first.settled()
  await second.settled()
  const context = await pageContext()
  const sources = context.playing().filter((source) => source.buffer === sound.buffer)
  assert.equal(sources.length, 1, 'one voice')
  const plays = (world: typeof first) =>
    (world.listener as unknown as { audio: { bySound: Map<unknown, unknown> } }).audio.bySound.has(
      sound,
    )
  assert.deepEqual([plays(first), plays(second)], [false, true], 'the second world’s')
})
