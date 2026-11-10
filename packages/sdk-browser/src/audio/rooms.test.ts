// Audio volumes: their walls muffle what crosses them, the listener inside hears their reverb — early
// reflections whose lines the engine takes from the box's size, then a tail drawn from the settings.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../sdk-core/src/world/object/index.ts'
import type { Sound } from '../../../sdk-core/src/world/object/sound.ts'
import { audioWorld, pageContext } from './audioWorld.fixture.ts'
import { FakeContext, FakeNode, asContext, seconds } from './fakeAudio.fixture.ts'
import { ReverbUnit } from './reverb.ts'
import type { SoundReverb } from '../../../sdk-core/src/world/object/soundSettings.ts'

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

type Tail = { getChannelData(channel: number): Float32Array; length: number }
type Unit = { convolver: { buffer: Tail }; lines: { delay: { delayTime: { value: number } } }[] }
/** A reverb configured with `reverb` for a box of `sizes`: its tail and its early lines. */
function configured(reverb: SoundReverb, sizes = [10, 10, 10]) {
  const context = new FakeContext()
  const unit = new ReverbUnit(asContext(context), context.destination as unknown as AudioNode)
  unit.configure(reverb, sizes)
  return unit as unknown as Unit
}
const tailResponse = (reverb: SoundReverb) => configured(reverb).convolver.buffer

test('the tail falls by its decay, its trebles faster under a low ratio, at unit energy', () => {
  const energy = (data: Float32Array, from: number, to: number) =>
    data.subarray(from, to).reduce((sum, value) => sum + value * value, 0)
  const tail = tailResponse({ decayTime: 1 })
  const data = tail.getChannelData(0)
  close(energy(data, 0, data.length), 1, 'unit energy, to the samples’ float precision', 1e-6)
  const tenth = Math.floor(data.length / 10)
  assert.ok(
    energy(data, 0, tenth) > 100 * energy(data, data.length - tenth, data.length),
    'it decays',
  )
  assert.equal(tail.length, 48000, 'one second at 48 kHz')
  const roughness = (ratio: number) => {
    const samples = tailResponse({ decayTime: 2, decayHFRatio: ratio }).getChannelData(0)
    let steps = 0
    for (let k = 24000; k < 48000; k++) steps += (samples[k] - samples[k - 1]) ** 2
    return steps / energy(samples, 24000, 48000)
  }
  assert.ok(roughness(0.2) < roughness(1.5), 'a low ratio leaves a darker, smoother tail')
  const lines = configured({}, [0.1, 0.1, 0.1]).lines.map((line) => line.delay.delayTime.value)
  assert.deepEqual(lines, Array(4).fill(128 / 48000 + 1e-4), 'never under a quantum')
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
