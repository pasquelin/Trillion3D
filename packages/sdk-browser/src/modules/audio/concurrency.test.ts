// Which sound gives way in a full concurrency group, rule by rule, and how the world's voices are
// given out: as the reference editor resolves them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { SoundConcurrency } from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
import { admitted } from './concurrency.ts'
import type { Voice } from './voice.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { asContext, FakeContext, seconds } from './fakeAudio.fixture.ts'

/** A context whose clock stands at 0: the rules' starts are dated on it. */
const CLOCK = asContext(new FakeContext())

type Rival = { order: number; distance: number; weight: number; loudness: number }
const rival = (order: number, distance: number, weight = 1, loudness = 1): Rival => ({
  order,
  distance,
  weight,
  loudness,
})

/** Who gives way when `newcomer` starts in a group of `rule` that `rivals` fill: the rival stopped,
 *  or `'newcomer'` when it does not start. */
function evicted(rule: SoundConcurrency['rule'], rivals: Rival[], newcomer: Rival) {
  const group = { maxCount: rivals.length, rule }
  const voiceOf = (given: Rival) => ({
    ...given,
    ended: false,
    sound: { concurrency: group, parent: null },
    finish() {
      this.ended = true
    },
  })
  const voices = rivals.map(voiceOf)
  if (!admitted(voices as unknown as Voice[], voiceOf(newcomer) as unknown as Voice, CLOCK))
    return 'newcomer'
  return rivals[voices.findIndex((voice) => voice.ended)]
}

test('each rule names the sound that gives way, ties going to the oldest or keeping the newcomer out', () => {
  const near = rival(0, 5, 2, 0.9),
    far = rival(1, 20, 1, 0.2),
    newcomer = rival(2, 10, 1.5, 0.5)
  assert.equal(evicted('preventNew', [near, far], newcomer), 'newcomer')
  assert.equal(evicted('stopOldest', [far, near], newcomer), near)
  assert.equal(evicted('stopFarthestThenOldest', [near, far], newcomer), far)
  assert.equal(
    evicted('stopFarthestThenOldest', [near], newcomer),
    'newcomer',
    'the newcomer is the farthest',
  )
  assert.equal(evicted('stopLowestPriority', [near, far], newcomer), far)
  assert.equal(evicted('stopQuietest', [near, far], newcomer), far)
  assert.equal(evicted('stopQuietest', [near], newcomer), 'newcomer')
  const twin = rival(3, 20)
  assert.equal(
    evicted('stopFarthestThenOldest', [twin, far], rival(4, 20)),
    far,
    'a tie stops the oldest',
  )
  assert.equal(evicted('stopFarthestThenPreventNew', [twin, far], rival(4, 20)), 'newcomer')
  assert.equal(evicted('stopLowestPriorityThenPreventNew', [far], rival(4, 3, 1)), 'newcomer')
})

test('a full group makes room by its rule, refuses a start too soon after the last, and counts per owner when asked', async () => {
  const world = audioWorld()
  const group = { maxCount: 2, rule: 'stopOldest' as const }
  const sounds = [0, 1, 2].map(() => object.sound(seconds(4), { loop: true, concurrency: group }))
  for (const sound of sounds) world.add(sound)
  await world.settled()
  assert.deepEqual(
    sounds.map((sound) => sound.playing),
    [false, true, true],
  )
  const prevent = { maxCount: 1, rule: 'preventNew' as const }
  const [first, second] = [0, 1].map(() =>
    object.sound(seconds(4), { loop: true, concurrency: prevent }),
  )
  world.add(first, second)
  assert.deepEqual([first.playing, second.playing], [true, false])
  const owned = { maxCount: 1, limitToOwner: true }
  const [a, b] = [object.group(), object.group()]
  a.add(object.sound(seconds(4), { loop: true, concurrency: owned }))
  b.add(object.sound(seconds(4), { loop: true, concurrency: owned }))
  world.add(a, b)
  assert.ok(
    (a.children[0] as never as { playing: boolean }).playing &&
      (b.children[0] as never as { playing: boolean }).playing,
  )
  const quick = { retriggerTime: 0.5 }
  const shot = object.sound(seconds(1), { concurrency: quick })
  const again = object.sound(seconds(1), { concurrency: quick })
  world.add(shot, again)
  assert.deepEqual([shot.playing, again.playing], [true, false])
})

test("past the world's voices the quietest are held silent, their time running, and come back where it stands", async () => {
  const world = audioWorld()
  world.listener.maxVoices = 2
  const sounds = [-5, -10, -30].map((z) => {
    const sound = object.sound(seconds(8), { loop: true })
    sound.position.set(0, 0, z)
    return sound
  })
  for (const sound of sounds) world.add(sound)
  await world.settled()
  const context = await pageContext()
  const start = context.currentTime
  world.frame()
  const live = () =>
    sounds.map((sound) => context.playing().some((source) => source.buffer === sound.buffer))
  assert.deepEqual(live(), [true, true, false], 'the farthest is held')
  assert.equal(sounds[2].playing, true, 'held, it still plays for the page')
  context.currentTime = start + 3
  sounds[2].position.set(0, 0, -1)
  sounds[0].position.set(0, 0, -39)
  world.frame()
  assert.deepEqual(live(), [false, true, true])
  const back = context.playing().find((source) => source.buffer === sounds[2].buffer)
  assert.deepEqual(back?.started, [start + 3, 3], 'it comes back three seconds in')
})
