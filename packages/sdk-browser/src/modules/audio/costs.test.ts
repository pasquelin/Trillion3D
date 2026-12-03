// What the audio pass and the writes between frames cost: the volumes' places read once a frame,
// the voices ranked once for a burst of writes, a level written to the master alone, one timer for
// a Doppler shift however many frames it lasts.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { audioWorld } from './audioWorld.fixture.ts'
import { seconds } from './fakeAudio.fixture.ts'

/** The world's sound, its methods counted where `names` says. */
function counted(world: ReturnType<typeof audioWorld>, ...names: string[]) {
  const audio = (world.listener as unknown as { audio: Record<string, unknown> }).audio
  const calls = Object.fromEntries(names.map((name) => [name, 0]))
  for (const name of names) {
    const own = audio[name] as (...args: unknown[]) => unknown
    audio[name] = (...args: unknown[]) => (calls[name]++, own.apply(audio, args))
  }
  return calls
}

/** `count` looping sounds in a row ahead of the camera. */
function row(count: number) {
  return Array.from({ length: count }, (_, k) => {
    const sound = object.sound(seconds(4), { loop: true })
    sound.position.set(k, 0, -5)
    return sound
  })
}

test("a frame reads each audio volume's place once, however many sounds it hears", async () => {
  const world = audioWorld()
  const volumes = [0, 1].map((k) => {
    const volume = object.audioVolume(null, {})
    volume.position.set(k * 50, 0, 0)
    volume.scale.set(10, 10, 10)
    return volume
  })
  const sounds = row(8)
  for (const node of [...volumes, ...sounds]) world.add(node)
  await world.settled()
  world.frame()
  let reads = 0
  for (const volume of volumes) {
    const own = volume.updateWorldMatrix.bind(volume)
    volume.updateWorldMatrix = (...args) => (reads++, own(...args))
  }
  for (const sound of sounds) sound.position.y = 1
  world.frame()
  assert.equal(reads, volumes.length)
})

test('a burst of writes between two frames ranks the voices once', async () => {
  const world = audioWorld()
  const sounds: Sound[] = row(8)
  for (const sound of sounds) world.add(sound)
  await world.settled()
  const calls = counted(world, 'rank')
  for (const sound of sounds) sound.volume = 0.5
  await Promise.resolve()
  assert.equal(calls.rank, 1, 'once the writes are made')
  world.frame()
  assert.equal(calls.rank, 2, 'and the frame that hears them')
})

test("the listener's level is written to its master alone, no voice heard again for it", async () => {
  const world = audioWorld()
  for (const sound of row(8)) world.add(sound)
  await world.settled()
  const calls = counted(world, 'heardNow')
  world.listener.volume = 0.5
  assert.equal(calls.heardNow, 0)
  const master = (
    world.listener as unknown as { audio: { mix: { master: { gain: { value: number } } } } }
  ).audio.mix.master
  assert.equal(master.gain.value, 0.5)
})

test('a Doppler shift lasting many frames arms one timer to bring the pitch back', async () => {
  const world = audioWorld()
  const sound = object.sound(seconds(4), { loop: true, doppler: 1 })
  sound.position.set(0, 0, -30)
  world.add(sound)
  await world.settled()
  world.frame()
  const timers = globalThis.setTimeout
  let armed = 0
  globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => (
    armed++,
    timers(...args)
  )) as typeof setTimeout
  try {
    for (let frame = 1; frame <= 10; frame++) {
      sound.position.z = -30 + frame * 0.5
      world.frame()
    }
  } finally {
    globalThis.setTimeout = timers
  }
  assert.equal(armed, 1)
})
