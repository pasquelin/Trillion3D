// The Doppler shift is read from frame to frame: a field written between two frames — a sequence's
// volume, a mix — hears the sound at once but leaves its speed and the listener's to the frame.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { seconds } from './fakeAudio.fixture.ts'

/** A tenth of the speed of sound towards the listener: the pitch's multiplier. */
const SHIFTED = 1 / (1 - 33 / 330)
const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

/** A horn 30 m ahead with a Doppler, and music beside it: a world of the two, its first frame drawn. */
async function horn() {
  const world = audioWorld()
  const sound = object.sound(seconds(10), { loop: true, doppler: 1 })
  sound.position.set(0, 0, -30)
  const music = object.sound(seconds(10), { loop: true, attenuation: null })
  world.add(sound, music)
  await world.settled()
  const context = await pageContext()
  world.frame()
  const rate = (of: Sound) =>
    context.playing().find((source) => source.buffer === of.buffer)!.playbackRate.value
  return { world, sound, music, rate }
}

test("the listener's Doppler survives a field written between two frames", async () => {
  for (const written of [false, true]) {
    const { world, music, sound, rate } = await horn()
    for (let frame = 1; frame <= 3; frame++) {
      world.camera.position.z = (-frame * 33) / 60
      world.camera.updateMatrixWorld()
      if (written) music.volume = 1 - frame * 0.01
      world.frame(1 / 60)
      close(rate(sound), SHIFTED, `frame ${frame}, a field written: ${written}`)
    }
  }
})

test("a sound's own Doppler survives a field of its own written between two frames", async () => {
  const { world, sound, rate } = await horn()
  for (let frame = 1; frame <= 3; frame++) {
    sound.position.z = -30 + (frame * 33) / 60
    sound.volume = 1 - frame * 0.01
    world.frame(1 / 60)
    close(rate(sound), SHIFTED, `frame ${frame}`)
  }
})
