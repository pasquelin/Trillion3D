// What stands between a sound and the listener muffles it: traced on the visibility channel within a
// budget a frame, every line of a tick in one batch, glass and leaves letting the line through.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Sound } from '../../../../sdk-core/src/modules/audio/sound.ts'
import { CAST_AT } from '../../../../sdk-core/src/physics/kit.fixture.ts'
import { CAST_WORDS, HIT_WORDS } from '../../../../sdk-core/src/physics/engine.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { writeCastChannel } from '../../physics/engine.ts'
import type { PhysicsSession } from '../../physics/session/engine.ts'
import type { Engine } from '../../session/engine/types.ts'
import type { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { audioWorld } from './audioWorld.fixture.ts'
import { seconds } from './fakeAudio.fixture.ts'

type Param = { value: number; calls: { seconds?: number }[] }
const nodesOf = (sound: Sound) =>
  sound._voice as unknown as { level: { gain: Param }; filter: { frequency: Param } }
const settle = async () => {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve()
}

/** An engine whose ray query answers `hits` in turn, the rays it was cast kept. */
function engineAnswering(...hits: ({ object: Object3D; distance: number } | null)[]) {
  const rays: { origin: number[]; reach: number }[] = []
  const engine = {
    castRay: async (ray: Ray, _filter: unknown, bounds: { reach: number }) => {
      rays.push({ origin: [ray.origin.x, ray.origin.y, ray.origin.z], reach: bounds.reach })
      return hits.length ? hits.shift()! : null
    },
  } as unknown as Engine
  return { engine, rays }
}
const wall = object.mesh(geometry.box(1, 1, 1), material.meshStandard({}))
const pane = object.mesh(
  geometry.box(1, 1, 1),
  material.meshStandard({ transparent: true, opacity: 0.3 }),
)
const muffled = {
  occlusion: true,
  occlusionVolume: 0.25,
  occlusionLowPass: 500,
  occlusionInterpolation: 0.3,
}

/** A world on `engine` with a looping muffled sound 10 m ahead, its first frame lived. */
async function firstFrame(engine: Engine) {
  const world = audioWorld({ engine })
  const sound = object.sound(seconds(4), { loop: true, attenuation: muffled })
  sound.position.set(0, 0, -10)
  world.add(sound)
  await world.settled()
  world.frame()
  await settle()
  return { world, sound }
}

test('a sound behind a wall is lowered and muffled once its trace answers, eased only after the first', async () => {
  const { engine, rays } = engineAnswering({ object: wall, distance: 4 })
  const { world, sound } = await firstFrame(engine)
  assert.equal(rays.length, 1)
  const { level, filter } = nodesOf(sound)
  assert.equal(level.gain.value, (1 - 6 / 36) * 0.25)
  assert.equal(filter.frequency.value, 500)
  const eased = () => level.gain.calls.at(-1)?.seconds ?? NaN
  assert.ok(Math.abs(eased() - 0.03) < 1e-9, 'the first answer is not eased in')
  sound.occlusionInterval = 0
  world.frame()
  await settle()
  assert.equal(level.gain.value, 1 - 6 / 36, 'clear again')
  assert.ok(Math.abs(eased() - 0.1) < 1e-9, 'eased over a third of the interpolation')
})

test('a pane of glass lets the line through: the next cast starts past it', async () => {
  const { engine, rays } = engineAnswering({ object: pane, distance: 3 }, null)
  const { sound } = await firstFrame(engine)
  assert.equal(rays.length, 2)
  assert.ok(Math.abs(rays[1].origin[2] - (-10 + 3.001)) < 1e-9, 'past the pane')
  assert.equal(nodesOf(sound).filter.frequency.value, 20000)
})

test('the traces of a frame stay within the budget, the sounds due taken in turn', async () => {
  const { engine, rays } = engineAnswering()
  const world = audioWorld({ engine })
  world.listener.occlusionTraces = 3
  const sounds = Array.from({ length: 10 }, (_, k) => {
    const sound = object.sound(seconds(4), { loop: true, attenuation: muffled })
    sound.position.set(k, 0, -5)
    return sound
  })
  for (const sound of sounds) world.add(sound)
  await world.settled()
  const traced = [3, 6, 9, 10]
  for (const count of traced) {
    world.frame()
    await settle()
    assert.equal(rays.length, count)
  }
  const origins = new Set(rays.map((ray) => ray.origin[0]))
  assert.equal(origins.size, 10, 'every sound traced once')
})

test('on the physics, every line of a tick goes in one query on the visibility channel, past the owner', async () => {
  const asked: Uint32Array[] = []
  const radio = object.group()
  const session = {
    cast: async (words: Uint32Array) => {
      asked.push(words.slice())
      const hits = new Uint32Array(HIT_WORDS * (words.length / CAST_WORDS)).fill(NO_INDEX)
      hits[0] = 7
      return hits
    },
    objectOf: (id: number) => (id === 7 ? wall : null),
    engineIdOf: (node: Object3D) => (node === radio ? 3 : -1),
  } as unknown as PhysicsSession
  const world = audioWorld({ physics: session })
  world.add(radio)
  const sounds = [0, 1, 2].map((k) => {
    const sound = object.sound(seconds(4), { loop: true, attenuation: muffled })
    sound.position.set(k, 0, -5)
    ;(k === 0 ? radio : world.scene).add(sound)
    return sound
  })
  await world.settled()
  world.frame()
  await settle()
  assert.equal(asked.length, 1, 'one message')
  assert.equal(asked[0].length, 3 * CAST_WORDS)
  const channel = new Uint32Array(CAST_WORDS)
  writeCastChannel(channel)
  for (let k = 0; k < 3; k++)
    assert.deepEqual(
      asked[0].subarray(k * CAST_WORDS + CAST_AT.channel, k * CAST_WORDS + CAST_AT.channel + 5),
      channel.subarray(CAST_AT.channel, CAST_AT.channel + 5),
    )
  const ignored = [0, 1, 2].map((k) => asked[0][k * CAST_WORDS + CAST_AT.ignored])
  assert.deepEqual(ignored, [3, NO_INDEX, NO_INDEX], "the radio's own body passed through")
  assert.equal(nodesOf(sounds[0]).filter.frequency.value, 500, 'the first line blocked')
  assert.equal(nodesOf(sounds[1]).filter.frequency.value, 20000)
})

test("the listener's line-of-sight query names what blocks, and how far along", async () => {
  const { engine } = engineAnswering({ object: pane, distance: 1 }, { object: wall, distance: 2 })
  const world = audioWorld({ engine })
  const hit = await world.listener.trace({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -10 })
  assert.equal(hit?.object, wall)
  assert.ok(Math.abs(hit!.distance - 3.001) < 1e-9)
  assert.equal(await world.listener.trace({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -10 }), null)
})

test("on the physics, a sound on a part of a body's mesh passes through that body, its owner's", async () => {
  const asked: Uint32Array[] = []
  const radio = object.group()
  const knob = object.group()
  radio.add(knob)
  const session = {
    cast: async (words: Uint32Array) => {
      asked.push(words.slice())
      return new Uint32Array(HIT_WORDS * (words.length / CAST_WORDS)).fill(NO_INDEX)
    },
    objectOf: () => null,
    engineIdOf: (node: Object3D) => (node === radio ? 3 : -1),
  } as unknown as PhysicsSession
  const world = audioWorld({ physics: session })
  world.add(radio)
  knob.add(object.sound(seconds(4), { loop: true, attenuation: muffled }))
  await world.settled()
  world.frame()
  await settle()
  assert.equal(asked[0][CAST_AT.ignored], 3, 'the body of the radio, the nearest above it')
})

test('frame after frame on the audio clock, a sound is traced again each of its intervals', async () => {
  const { engine, rays } = engineAnswering()
  const world = audioWorld({ engine })
  const sound = object.sound(seconds(4), { loop: true, attenuation: muffled })
  sound.position.set(0, 0, -5)
  world.add(sound)
  await world.settled()
  for (let frame = 0; frame < 9; frame++) {
    world.frame(1 / 16)
    await settle()
  }
  assert.equal(rays.length, 5, 'half a second of frames 1/16 s apart: a trace each other frame')
})
