// A sound node and an audio volume, without a world's sound: their fields and defaults, what they
// tell the player of the world they enter, and a start asked out of every world, kept until one.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../world/object/index.ts'
import { Group, type Object3D } from '../../world/object/object3d.ts'
import { playSoundsThrough, Sound, type SoundPlayer } from './sound.ts'
import type { SceneLink } from '../../world/object/sceneLink.ts'

/** A scene whose link files its sounds with a player that writes down what it hears. */
function heardScene() {
  const heard: string[] = []
  const scene = new Group()
  const link = { pose() {}, posed() {}, structure() {}, content() {} } as SceneLink
  scene._link = link
  const name = (node: Object3D) => node.name || node.type
  const player: SoundPlayer = {
    entered: (node) =>
      void heard.push(`entered ${name(node)} ${(node as Sound)._player === player}`),
    left: (node) => void heard.push(`left ${name(node)}`),
    asked: (sound) => void heard.push(`asked ${sound._start?.offset}`),
    stop: (sound) => void heard.push(`stop ${name(sound)}`),
    seek: () => false,
    fade: () => false,
    changed: (node) => void heard.push(`changed ${name(node)}`),
    clock: () => 0,
  }
  playSoundsThrough(link, player)
  return { scene, heard }
}

const BUFFER = { duration: 3 }

test("a sound's fields start at the reference editor's defaults and keep what it is made with", () => {
  const sound = object.sound(BUFFER, { loop: true, volume: 0.5 })
  assert.deepEqual(
    [sound.autoplay, sound.loop, sound.volume, sound.pitch, sound.paused, sound.ui, sound.priority],
    [true, true, 0.5, 1, false, false, 1],
  )
  assert.deepEqual([sound.doppler, sound.soundClass, sound.occlusionInterval], [0, '', 0.1])
  assert.deepEqual(sound.attenuation, {}, 'placed, every attenuation default')
  assert.equal(object.sound(BUFFER, { attenuation: null }).attenuation, null)
  assert.equal(sound.buffer, BUFFER)
  assert.deepEqual([sound.playing, sound.time], [false, 0])
})

test('a sound files itself with the player of the world it enters, its player set first, and leaves it', () => {
  const { scene, heard } = heardScene()
  const sound = object.sound(BUFFER)
  sound.name = 'bell'
  const tower = object.group()
  tower.add(sound)
  scene.add(tower)
  sound.volume = 0.3
  sound.volume = 0.3
  sound.attenuation = null
  scene.remove(tower)
  sound.volume = 0.7
  assert.deepEqual(heard, ['entered bell true', 'changed bell', 'changed bell', 'left bell'])
  assert.equal(sound._player, null)
})

test('a start asked out of every world waits, its offset sought, and plays once the sound enters one', () => {
  const { scene, heard } = heardScene()
  const sound = object.sound(BUFFER, { autoplay: false })
  sound.play(1)
  sound.seek(2)
  assert.deepEqual([sound.playing, sound.time], [true, 2])
  sound.fadeOut(1)
  assert.equal(sound.playing, false, 'a fade out with nothing playing stops it')
  sound.fadeIn(0.5, 0.8, 1.5)
  assert.deepEqual(sound._start, { offset: 1.5, fade: 0.5, level: 0.8 })
  scene.add(sound)
  sound.play(-4)
  assert.deepEqual(heard, ['entered Sound true', 'asked 0'])
})

test('a volume adjusted while no voice plays is the held start’s, from where its own fade starts', () => {
  const { scene } = heardScene() // its player plays no voice: every fade asked of it is refused
  const sound = object.sound(BUFFER, { autoplay: false })
  scene.add(sound)
  sound.fadeIn(0.5, 0.8, 1.5)
  sound.adjustVolume(1, 0.3)
  assert.deepEqual(sound._start, { offset: 1.5, fade: 1, level: 0.3, from: 0 }, 'from silence')
  sound.play(1)
  sound.adjustVolume(-2, 0.2)
  assert.deepEqual(sound._start, { offset: 1, fade: 0, level: 0.2, from: 1 }, 'at once')
  sound.stop()
  sound.adjustVolume(1, 0.5)
  assert.equal(sound.playing, false, 'nothing held, nothing started')
})

test('a copy of a sound takes its buffer and fields, none of its play', () => {
  const sound = object.sound(BUFFER, { pitch: 2, concurrency: { maxCount: 3 } })
  sound.play(1)
  const copy = sound.clone()
  assert.ok(copy instanceof Sound)
  assert.deepEqual([copy.buffer, copy.pitch, copy.concurrency], [BUFFER, 2, sound.concurrency])
  assert.equal(copy.playing, false)
})

test('an audio volume carries its priority, reverb and walls, tells its world, and copies them', () => {
  const { scene, heard } = heardScene()
  const hall = object.audioVolume({ decayTime: 3 }, { exteriorVolume: 0.5 })
  assert.deepEqual(
    [hall.priority, hall.enabled, hall.reverb, hall.zone],
    [0, true, { decayTime: 3 }, { exteriorVolume: 0.5 }],
  )
  assert.equal(object.audioVolume().reverb !== null, true, 'a reverb of every default')
  scene.add(hall)
  hall.priority = 2
  hall.enabled = false
  hall.reverb = null
  hall.zone = {}
  const copy = hall.clone()
  assert.deepEqual([copy.priority, copy.enabled, copy.reverb], [2, false, null])
  assert.deepEqual(heard, ['entered AudioVolume true', ...Array(4).fill('changed AudioVolume')])
})

test('a number a sound reads that is not finite, or out of its range, is refused by its name', () => {
  const sound = object.sound(BUFFER)
  assert.throws(() => (sound.pitch = Number.NaN), /sound\.pitch/)
  assert.throws(() => (sound.volume = -1), /sound\.volume/)
  assert.throws(() => (sound.volume = Infinity), /sound\.volume/)
  assert.throws(() => (sound.priority = 101), /sound\.priority/)
  assert.throws(() => (sound.doppler = -0.5), /sound\.doppler/)
  assert.throws(() => (sound.occlusionInterval = Number.NaN), /sound\.occlusionInterval/)
  assert.throws(() => object.sound(BUFFER, { volume: Number.NaN }), /sound\.volume/)
  sound.play(1)
  assert.throws(() => sound.adjustVolume(1, Number.NaN), /sound\.level/)
  assert.throws(() => sound.adjustVolume(1, Infinity), /sound\.level/)
  assert.throws(() => sound.fadeIn(1, -0.5), /sound\.level/)
  assert.deepEqual(sound._start, { offset: 1, fade: 0, level: 1 }, 'the start held as it was')
  assert.deepEqual([sound.pitch, sound.volume, sound.priority], [1, 1, 1], 'kept as they were')
  sound.pitch = 8
  sound.volume = 0
  assert.deepEqual([sound.pitch, sound.volume], [8, 0], 'a pitch past 4 is clamped where heard')
})
