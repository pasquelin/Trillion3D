// Audio volumes: their walls muffle what crosses them, the listener inside hears their reverb — early
// reflections whose lines the engine takes from the box's size, then a tail drawn from the settings —
// brought in and faded out over its fade time, never cut while heard.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { FakeNode, seconds } from './fakeAudio.fixture.ts'

const close = (actual: number, expected: number, what: string, within = 1e-9) =>
  assert.ok(Math.abs(actual - expected) < within, `${what}: ${actual} ≠ ${expected}`)
type Nodes = { level: { gain: { value: number } }; filter: { frequency: { value: number } } }
const nodesOf = (sound: Sound) => sound._voice as unknown as Nodes
/** A sound with no falloff of its own, at `(x, 0, z)`. */
function placed(x: number, z: number) {
  const sound = object.sound(seconds(4), { loop: true, attenuation: { attenuate: false } })
  sound.position.set(x, 0, z)
  return sound
}

test('the walls of the volume the listener stands in muffle the sounds outside; those of another, the sounds inside', async () => {
  const world = audioWorld()
  const room = object.audioVolume(null, {
    exteriorVolume: 0.5,
    exteriorLPF: 800,
    interiorVolume: 0.4,
  })
  room.scale.set(10, 10, 10)
  const cellar = object.audioVolume(null, { interiorVolume: 0.3, interiorLPF: 300 })
  cellar.position.set(0, 0, -100)
  cellar.scale.set(10, 10, 10)
  const [inside, outside, below] = [placed(2, -2), placed(0, -50), placed(0, -100)]
  world.add(room, cellar, inside, outside, below)
  await world.settled()
  world.frame()
  assert.equal(nodesOf(inside).level.gain.value, 1, 'in the same room')
  assert.equal(nodesOf(outside).level.gain.value, 0.5)
  assert.equal(nodesOf(outside).filter.frequency.value, 800)
  close(nodesOf(below).level.gain.value, 0.3 * 0.5, 'its interior times our exterior')
  assert.equal(nodesOf(below).filter.frequency.value, 300)
  world.camera.position.set(0, 0, -60)
  world.frame()
  assert.equal(nodesOf(inside).level.gain.value, 0.4, 'heard from outside its room')
  assert.equal(nodesOf(outside).level.gain.value, 1)
  room.enabled = false
  assert.equal(nodesOf(inside).level.gain.value, 1, 'a volume disabled is no wall')
})

test("the listener inside a volume hears its reverb come in; its early lines follow the box's size", async () => {
  const world = audioWorld()
  const hall = object.audioVolume({ volume: 0.7, decayTime: 2 })
  hall.scale.set(33, 16.5, 66)
  world.add(hall, placed(0, -3))
  await world.settled()
  world.frame()
  const context = await pageContext()
  type Unit = {
    wet: { gain: { value: number } }
    lines: { delay: { delayTime: { value: number } } }[]
  }
  const unitOf = () => {
    const rooms = (
      world.listener as unknown as { audio: { rooms: { rooms: Map<unknown, { unit: Unit }> } } }
    ).audio.rooms.rooms
    return rooms.get(hall)!.unit
  }
  assert.equal(unitOf().wet.gain.value, 0.7)
  assert.deepEqual(
    unitOf().lines.map((line) => line.delay.delayTime.value),
    [0.1, 0.05, 0.2, (33 + 16.5 + 66) / 3 / 330],
  )
  hall.scale.set(66, 16.5, 66)
  world.frame()
  assert.equal(unitOf().lines[0].delay.delayTime.value, 0.2, 'resized, its lines follow')
  world.camera.position.set(0, 0, 100)
  world.frame()
  assert.equal(unitOf().wet.gain.value, 0, 'out of the hall, its reverb goes out')
  assert.ok(context.sources.length > 0)
})

test('a reverb faded out is cut off the sends, and fed again once the listener comes back', async () => {
  const world = audioWorld()
  const hall = object.audioVolume({ fadeTime: 0.03 })
  hall.scale.set(20, 20, 20)
  world.add(hall, placed(0, -3))
  await world.settled()
  world.frame()
  type Audio = {
    mix: { reverb: FakeNode }
    rooms: { rooms: Map<unknown, { unit: { input: FakeNode } }> }
  }
  const audio = (world.listener as unknown as { audio: Audio }).audio
  const input = audio.rooms.rooms.get(hall)!.unit.input
  assert.ok(audio.mix.reverb.outputs.has(input), 'fed while heard')
  world.camera.position.set(0, 0, 100)
  world.frame()
  await new Promise((settle) => setTimeout(settle, 80))
  assert.ok(!audio.mix.reverb.outputs.has(input), 'cut once faded out')
  world.camera.position.set(0, 0, 0)
  world.frame()
  assert.ok(audio.mix.reverb.outputs.has(input), 'fed again')
})

type Gain = FakeNode & { gain: { calls: { kind: string; value: number; seconds?: number }[] } }
type Heard = { mix: { reverb: FakeNode; master: Gain }; rooms: { rooms: Map<unknown, Room> } }
type Room = { unit: { input: FakeNode; wet: Gain } }
/** A world whose listener stands in a hall of `fadeTime`, its reverb heard, and how to step out
 *  and back. */
async function inHall(fadeTime: number) {
  const world = audioWorld()
  const hall = object.audioVolume({ fadeTime })
  hall.scale.set(20, 20, 20)
  world.add(hall, placed(0, -3))
  await world.settled()
  world.frame()
  const audio = (world.listener as unknown as { audio: Heard }).audio
  const { input, wet } = audio.rooms.rooms.get(hall)!.unit
  const step = (z: number) => {
    world.camera.position.set(0, 0, z)
    world.frame()
  }
  const fed = () => audio.mix.reverb.outputs.has(input)
  return { world, hall, audio, wet, fed, leave: () => step(100), enter: () => step(0) }
}

test('a reverb left, come back to and left again is cut only once its last fade ran out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { fed, leave, enter } = await inHall(0.06) // eased over 0.02 s, cut 0.1 s after a leave
  leave()
  t.mock.timers.tick(50)
  enter()
  t.mock.timers.tick(60)
  assert.ok(fed(), 'the first leave cuts nothing once the listener came back')
  leave()
  t.mock.timers.tick(50)
  assert.ok(fed(), 'fed while the second fade runs')
  t.mock.timers.tick(60)
  assert.ok(!fed(), 'cut once the second fade ran out')
})

test('a reverb switched off twice then on again is not cut by its first fade', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { hall, fed } = await inHall(0.06)
  hall.reverb = { fadeTime: 0.06, apply: false }
  t.mock.timers.tick(50)
  hall.reverb = { fadeTime: 0.06, apply: false, volume: 0.5 }
  t.mock.timers.tick(10)
  hall.reverb = { fadeTime: 0.06 }
  t.mock.timers.tick(150)
  assert.ok(fed(), 'fed while heard')
})

test('a reverb switched off, told so again while it fades, is cut when its first fade ran out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { hall, wet, fed } = await inHall(0.06)
  hall.reverb = { fadeTime: 0.06, apply: false }
  t.mock.timers.tick(50)
  hall.reverb = { fadeTime: 0.06, apply: false, volume: 0.5 }
  t.mock.timers.tick(60)
  assert.ok(!fed(), 'cut, not put off')
  const written = wet.gain.calls.length
  hall.reverb = { fadeTime: 0.06, apply: false, volume: 0.4 }
  assert.equal(wet.gain.calls.length, written, 'cut already: nothing faded again')
})

test('a volume taken off the world fades its reverb out before letting it go', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { world, hall, wet, fed } = await inHall(0.06)
  world.scene.remove(hall)
  assert.ok(wet.outputs.size > 0, 'heard while it fades')
  const { kind, value, seconds } = wet.gain.calls.at(-1)!
  assert.deepEqual(
    { kind, value, seconds },
    { kind: 'target', value: 0, seconds: 0.02 },
    'its fade',
  )
  t.mock.timers.tick(100)
  assert.ok(!fed(), 'cut off the sends')
  assert.equal(wet.outputs.size, 0, 'let go')
})

test('a reverb already cut off the sends is let go without cutting it again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { world, hall, wet, leave } = await inHall(0.06)
  leave()
  t.mock.timers.tick(100)
  world.scene.remove(hall)
  t.mock.timers.tick(100)
  assert.equal(wet.outputs.size, 0, 'let go, nothing refused')
})

test('a world disposed fades its master and its reverbs out over a few milliseconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { world, audio, wet, fed } = await inHall(2)
  const master = audio.mix.master
  world.listener._dispose()
  assert.ok(master.outputs.size > 0, 'on the speakers while it fades')
  assert.equal(master.gain.calls.at(-1)?.value, 0)
  assert.equal(wet.gain.calls.at(-1)?.seconds, 0.003)
  t.mock.timers.tick(20)
  assert.equal(master.outputs.size, 0, 'off the speakers')
  assert.ok(!fed(), 'its reverb cut off the sends')
})

test('a world disposed while a reverb it left fades out cuts that send once, refusing nothing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { world, fed, leave } = await inHall(2)
  leave()
  world.listener._dispose()
  t.mock.timers.tick(20_000)
  assert.ok(!fed(), 'cut off the sends')
})

test('a class mixes its sounds: their level on its bus, their pitch with theirs', async () => {
  const world = audioWorld()
  const music = object.sound(seconds(4), { loop: true, soundClass: 'music', attenuation: null })
  world.listener.mixClass('music', { volume: 0.25, pitch: 2 })
  world.add(music)
  await world.settled()
  const context = await pageContext()
  const source = context.playing().find((one) => one.buffer === music.buffer)!
  assert.equal(source.playbackRate.value, 2)
  const bus = [...(music._voice as unknown as { filter: FakeNode }).filter.outputs].find(
    (node) =>
      node.kind === 'gain' && (node as unknown as { gain: { value: number } }).gain.value === 0.25,
  )
  assert.ok(bus, 'the sound plays into its class bus at the class level')
  world.listener.mixClass('music', { pitch: 0.5 })
  assert.equal(source.playbackRate.value, 0.5)
})

test('a sound not placed round the listener stands in its zone: no wall muffles it', async () => {
  const world = audioWorld()
  const room = object.audioVolume(null, { exteriorVolume: 0.5, exteriorLPF: 800 })
  room.scale.set(10, 10, 10)
  const unplaced = { spatialize: false, attenuate: false }
  const flat = object.sound(seconds(4), { loop: true, attenuation: unplaced })
  flat.position.set(0, 0, -50)
  world.add(room, flat)
  await world.settled()
  world.frame()
  assert.equal(nodesOf(flat).level.gain.value, 1)
  assert.equal(nodesOf(flat).filter.frequency.value, 20000)
})
