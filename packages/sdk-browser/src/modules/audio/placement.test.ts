// A sound is placed by the engine where its node stands, round the listener the world's camera or
// a node carries, at each drawn frame; a frame where nothing moved hears nothing again.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { seconds, writes, type FakeContext } from './fakeAudio.fixture.ts'

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual} ≠ ${expected}`)

type Heard = {
  panner: {
    positionX: { value: number }
    positionY: { value: number }
    positionZ: { value: number }
  }
  level: { gain: { value: number } }
}
/** The voice the sound plays through: its panner's place and its level. */
const voiceOf = (sound: Sound) => sound._voice as unknown as Heard

/** The source playing `sound`'s buffer. */
const sourceOf = (context: FakeContext, sound: Sound) =>
  context.playing().find((source) => source.buffer === sound.buffer)!

test("a sound on a node is placed in the listener's frame at each frame, the page copying nothing", async () => {
  const world = audioWorld()
  const cart = object.group()
  cart.position.set(3, 0, 0)
  const sound = object.sound(seconds(4), { loop: true })
  cart.add(sound)
  world.add(cart)
  await world.settled()
  world.frame()
  close(voiceOf(sound).panner.positionX.value, 3, 'to the right of the camera')
  cart.position.set(0, 2, -5)
  world.frame()
  const { positionX, positionY, positionZ } = voiceOf(sound).panner
  close(positionX.value, 0, 'ahead: x')
  close(positionY.value, 2, 'ahead: y')
  close(positionZ.value, -5, 'ahead: z')
  // The camera turned a quarter to its left looks down the world's -x: the sound is on its right.
  world.camera.rotation.set(0, Math.PI / 2, 0)
  world.frame()
  close(voiceOf(sound).panner.positionX.value, 5, 'turned, on the right')
})

test('a field written between two frames while the camera moved leaves every sound heard again at the frame', async () => {
  const world = audioWorld()
  const [left, right] = [-4, 4].map((x) => {
    const sound = object.sound(seconds(4), { loop: true })
    sound.position.set(x, 0, 0)
    return sound
  })
  world.add(left, right)
  await world.settled()
  world.frame()
  world.camera.position.set(0, 0, 10)
  left.volume = 0.5 // a sequence's write, read outside the frame
  world.frame()
  close(voiceOf(right).panner.positionZ.value, -10, 'the other sound placed from the moved camera')
})

test("the listener can be a node, the camera's place then not read", async () => {
  const world = audioWorld()
  const head = object.group()
  head.position.set(10, 0, 0)
  world.add(head)
  const sound = object.sound(seconds(4), { loop: true })
  world.add(sound)
  world.listener.node = head
  await world.settled()
  world.frame()
  close(voiceOf(sound).panner.positionX.value, -10, 'on the left of the head')
})

test('the level is the volume times what the shape and its falloff leave', async () => {
  const world = audioWorld()
  const sound = object.sound(seconds(4), { loop: true, volume: 0.8 })
  sound.position.set(0, 0, -22)
  world.add(sound)
  await world.settled()
  world.frame()
  close(voiceOf(sound).level.gain.value, 0.8 * (1 - 18 / 36), 'half way through the falloff')
  sound.volume = 0.4
  close(voiceOf(sound).level.gain.value, 0.4 * 0.5, 'a volume written is heard at once')
  sound.attenuation = null
  world.frame()
  const flat = sound._voice as unknown as { panner: unknown; level: { gain: { value: number } } }
  assert.equal(flat.panner, null, 'no attenuation: heard in the middle, never placed')
  close(flat.level.gain.value, 0.4, 'and at its level wherever it stands')
})

test('a frame where nothing moved reads no settings and writes no parameter', async () => {
  const world = audioWorld()
  let reads = 0
  const attenuation = new Proxy(
    { falloffDistance: 50 },
    { get: (on, key) => (reads++, Reflect.get(on, key)) },
  )
  const sounds = Array.from({ length: 8 }, (_, k) => {
    const sound = object.sound(seconds(4), { loop: true, attenuation })
    sound.position.set(k, 0, -10)
    return sound
  })
  for (const sound of sounds) world.add(sound)
  await world.settled()
  world.frame()
  const [readBefore, writtenBefore] = [reads, writes.count]
  world.frame()
  world.frame()
  assert.equal(reads, readBefore, 'no settings read')
  assert.equal(writes.count, writtenBefore, 'no parameter written')
  // Moved to where it stood: heard again, every value as it was, so nothing written.
  sounds[0].position.set(0, 0, -10)
  sounds[0].updateMatrix()
  world.frame()
  assert.equal(writes.count, writtenBefore, 'a hearing that changes nothing writes nothing')
})

test('a sound coming at the listener sounds higher, and back at its own pitch once still', async () => {
  const world = audioWorld()
  const sound = object.sound(seconds(4), { loop: true, doppler: 1 })
  sound.position.set(0, 0, -20)
  world.add(sound)
  await world.settled()
  const context = await pageContext()
  world.frame()
  sound.position.set(0, 0, -20 + 33 / 60)
  world.frame(1 / 60)
  close(
    sourceOf(context, sound).playbackRate.value,
    1 / (1 - 33 / 330),
    'a tenth of the speed of sound',
  )
  world.frame(1 / 60)
  close(sourceOf(context, sound).playbackRate.value, 1, 'still')
})

test("a sound in the listener's focus is heard at its focus distance scale", async () => {
  const world = audioWorld()
  const focus = { radius: 0, falloffDistance: 20, focus: true, focusDistanceScale: 0.5 }
  const sound = object.sound(seconds(4), { loop: true, attenuation: focus })
  sound.position.set(0, 0, -10)
  world.add(sound)
  await world.settled()
  world.frame()
  close(voiceOf(sound).level.gain.value, 1 - 5 / 20, 'ten metres ahead heard as five')
})
