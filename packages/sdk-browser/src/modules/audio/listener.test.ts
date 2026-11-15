// The world's ears cost nothing until a sound plays: no family fetched, no context made, no frame
// hook; the first sound fetches them, and what was asked meanwhile is played in its order.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { families } from '../../session/host/families.ts'
import type { Engine } from '../../session/engine/types.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { seconds } from './fakeAudio.fixture.ts'

test('a world whose sounds do not play fetches no audio family and runs nothing at its frames', async () => {
  const world = audioWorld()
  world.add(object.sound(seconds(2), { autoplay: false }))
  world.listener.volume = 0.5
  assert.equal(await world.listener.trace({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }), null)
  await families.audio.settled() // a load started would be waited for here
  await new Promise((settle) => setTimeout(settle, 20))
  assert.equal(families.audio.arrived, false)
  assert.equal(world.hooks(), 0)
  assert.equal(world.listener.time, 0)
  const sound = object.sound(seconds(2))
  world.add(sound)
  await world.settled()
  assert.equal(families.audio.arrived, true)
  assert.equal(world.hooks(), 1)
  assert.equal(sound.playing, true)
})

test('a sound asked to play and stopped before the family arrived does not play', async () => {
  const world = audioWorld()
  const sound = object.sound(seconds(2), { autoplay: false })
  world.add(sound)
  sound.play(1)
  sound.stop()
  await world.settled()
  const context = await pageContext()
  assert.equal(sound.playing, false)
  assert.ok(!context.playing().some((source) => source.buffer === sound.buffer))
})

test('a sound plays only in a world: added it starts, taken off it stops', async () => {
  const world = audioWorld()
  const sound = object.sound(seconds(3), { loop: true })
  sound.play(0.5)
  assert.equal(sound.time, 0.5, 'a start asked out of a world waits with its offset')
  world.add(sound)
  await world.settled()
  const context = await pageContext()
  const source = context.playing().find((one) => one.buffer === sound.buffer)
  assert.deepEqual(source?.started, [context.currentTime, 0.5])
  world.scene.remove(sound)
  assert.equal(source?.stopped, true)
  assert.equal(sound.playing, false)
})

test("the listener's fields are checked, and a world disposed asks nothing more", async () => {
  const world = audioWorld()
  const { listener } = world
  assert.deepEqual(
    [
      listener.node,
      listener.volume,
      listener.paused,
      listener.timeScale,
      listener.maxVoices,
      listener.occlusionTraces,
      listener.hrtf,
    ],
    [null, 1, false, 1, 32, 8, false],
    'the camera’s ears, each field at its rule’s default',
  )
  assert.throws(() => (world.listener.volume = -1), {
    name: 'TypeError',
    message: 'world.listener.volume must be a finite number of at least 0, not -1.',
  })
  assert.throws(() => (world.listener.timeScale = Number.NaN), {
    name: 'TypeError',
    message: /^world\.listener\.timeScale must be/,
  })
  assert.throws(() => (world.listener.hrtf = 1 as never), {
    name: 'TypeError',
    message: 'world.listener.hrtf must be true or false, not 1.',
  })
  world.listener.maxVoices = 7.8
  assert.equal(world.listener.maxVoices, 7)
  world.listener._dispose()
  const line = world.listener.trace({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })
  await assert.rejects(line, /listener\.trace/)
})

test('a line in flight when its world is disposed is refused by name, never left unanswered', async () => {
  const engine = { castRay: () => new Promise(() => {}) } as unknown as Engine
  const world = audioWorld({ engine })
  const line = world.listener.trace({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -5 })
  await Promise.resolve()
  world.listener._dispose()
  await assert.rejects(line, /listener\.trace/)
})

test('a listener node destroyed hands the ears back to the camera, as the reference does when its actor goes', async () => {
  const world = audioWorld()
  const head = object.group()
  head.position.set(10, 0, 0)
  const sound = object.sound(seconds(4), { loop: true })
  world.add(head, sound)
  world.listener.node = head
  await world.settled()
  world.frame()
  head.destroy()
  world.frame()
  assert.equal(world.listener.node, null)
  const panner = (sound._voice as unknown as { panner: { positionX: { value: number } } }).panner
  assert.ok(Math.abs(panner.positionX.value) < 1e-9, 'heard from the camera again')
})

test('a class mix that is not finite, or below 0, is refused by its name', () => {
  const world = audioWorld()
  for (const [field, value] of [
    ['volume', Number.NaN],
    ['pitch', -1],
    ['fadeTime', Infinity],
  ] as const)
    assert.throws(() => world.listener.mixClass('music', { [field]: value }), {
      name: 'TypeError',
      message: `world.listener.mixClass('music').${field} must be a finite number of at least 0, not ${value}.`,
    })
})
