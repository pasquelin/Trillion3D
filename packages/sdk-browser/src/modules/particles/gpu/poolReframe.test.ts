// A pool's space switched while it lives (`poolReshape.ts`, `reframeWgsl.ts`): its live particles
// re-expressed in the new frame by the shipped program, first in the image's pass, over the window
// the last bound wrote in its arena, where they stood in the world; a dead one, or one past the
// window, left; a switch made before the pool held a particle owed to none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ParticleEmitter } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import {
  PARTICLE_FLOATS,
  type ParticlePool,
} from '../../../../../sdk-core/src/modules/particles/particles.ts'
import {
  axisAngleQuaternion,
  rotateByQuaternion,
} from '../../../../../math/src/quaternion/quaternion.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { ARENA_HEAD_BYTES, WINDOW_BYTES } from './stateWgsl.ts'
import { REFRAME, reframeWgsl } from './reframeWgsl.ts'
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'

type Bound = { entries: { resource: { buffer: { data: Uint8Array } } }[] }
const floatsOf = ({ data }: { data: Uint8Array }) =>
  new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
const HEAD = ARENA_HEAD_BYTES / 4,
  WINDOW_WORDS = WINDOW_BYTES / 4

/** `reframe` dispatched with `bind` at `offsets`, run by the shipped program on the bytes the group
 *  binds: its words at their offset among the image's, the pool's window its member's head of its
 *  arena's state, its slots from its first. */
function reframeKernel(bind: Bound, [offset]: readonly number[]) {
  const [words, state] = bind.entries.map(({ resource }) => resource.buffer)
  const framed = floatsOf(words).subarray(offset / 4),
    placed = new Uint32Array(framed.buffer, framed.byteOffset, REFRAME.words),
    member = placed[REFRAME.at.member],
    floats = floatsOf(state),
    head = new Uint32Array(state.data.buffer, state.data.byteOffset, HEAD),
    windowAt = member * WINDOW_WORDS
  const vec = (at: number) => Array.from(floats.subarray(at, at + 4))
  const particles = Array.from({ length: (floats.length - HEAD) / PARTICLE_FLOATS }, (_, slot) => {
    const at = HEAD + slot * PARTICLE_FLOATS
    return { position: vec(at), velocity: vec(at + 4), shape: vec(at + 8), color: vec(at + 12) }
  })
  const rows = [0, 1, 2].map((row) => Array.from(framed.subarray(row * 4, row * 4 + 4)))
  const scope = {
    framing: { rows, member, base: placed[REFRAME.at.base] },
    state: {
      heads: Object.assign([], {
        [member]: { first: head[windowAt + 4], instances: head[windowAt + 1] },
      }),
      particles,
    },
  }
  const run = shaderRun<{ reframe: (id: number[], n: number[]) => void }>(
    reframeWgsl(),
    ['reframe'],
    scope,
  )
  for (let k = 0; k < particles.length; k++) run.reframe([k, 0, 0], [particles.length, 1, 1])
  scope.state.particles.forEach((p, slot) =>
    floats.set(
      [...p.position, ...p.velocity, ...p.shape, ...p.color],
      HEAD + slot * PARTICLE_FLOATS,
    ),
  )
}

/** Where `p`, a point of `pool`'s frame, stands in the world. */
function worldOf(pool: ParticlePool, p: ArrayLike<number>) {
  if (pool.space === 'world') return [0, 1, 2].map((axis) => p[axis] + pool.anchor[axis])
  const turned = rotateByQuaternion(new Float64Array(3), pool.orientation, p[0], p[1], p[2])
  return [0, 1, 2].map((axis) => turned[axis] + pool.origin[axis])
}

const TURN = [
  ...axisAngleQuaternion(
    new Float64Array(4),
    [0.2, 1, 0.4].map((x) => x / Math.hypot(0.2, 1, 0.4)),
    0.8,
  ),
]
/** Two live particles and a dead one in the window, a live one past it: position and age, then
 *  velocity and life. */
const SLOTS = [
  [1, 2, 3, 0, 0, 1, 0, 100],
  [-4, 0, 1, 50, 1, 0, 0, 10],
  [0, -1, 2, 0, 0, 0, 2, 100],
  [9, 9, 9, 0, 0, 0, 0, 100],
]

/** A pool at `[5, 1, -2]` turned by `TURN` on a device whose `reframe` runs the shipped program,
 *  `before` done to its emitter before its first image, its programs landed and `SLOTS` written. */
async function reframing(before: (emitter: ParticleEmitter) => void = () => {}) {
  const gpu = fakeDevice({
    kernel: (entry, bind, offsets = [0]) =>
      entry === 'reframe' ? () => reframeKernel(bind as Bound, offsets) : undefined,
  })
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const emitter = new ParticleEmitter({
    capacity: 4,
    lifetime: 100,
    origin: [5, 1, -2],
    orientation: TURN,
  })
  before(emitter)
  const frame = () => {
    emitter.pool.advance(1 / 60)
    particles.run([emitter.pool], gpu.device.createCommandEncoder())
  }
  for (let i = 0; i < 3; i++, await tick()) {
    emitter.advance(0.01)
    frame()
  }
  const state = gpu.buffers.filter(({ label }) => label === `${PARTICLES_PASS} arena state`).at(-1)!
  const floats = floatsOf(state)
  new Uint32Array(state.data.buffer, state.data.byteOffset, HEAD).set([4, 3, 0, 0, 0])
  SLOTS.forEach((words, slot) => floats.set(words, HEAD + slot * PARTICLE_FLOATS))
  const at = (slot: number) =>
    floats.subarray(HEAD + slot * PARTICLE_FLOATS, HEAD + slot * PARTICLE_FLOATS + 8)
  return { gpu, emitter, pool: emitter.pool, frame, at }
}

/** The entry points `gpu`'s passes set, in order. */
const entriesOf = (gpu: ReturnType<typeof fakeDevice>) =>
  gpu.computePasses.flatMap(({ commands }) =>
    commands.flatMap(([name, [x]]) =>
      name === 'setPipeline' ? [(x as { entryPoint: string }).entryPoint] : [],
    ),
  )

const near = (a: readonly number[], b: readonly number[], what: string) =>
  a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 1e-5, `${what}: ${a} against ${b}`))

test('WebGPU: a space switched re-expresses the live particles where they stand, first in the pass', async () => {
  const { gpu, emitter, pool, frame, at } = await reframing()
  const world = [0, 2].map((slot) => worldOf(pool, SLOTS[slot]))
  // Moved away from its anchor first: its world-space particles stay where they are.
  emitter.update({ origin: [2, 3, 4] })
  emitter.update({ space: 'local' })
  emitter.update({ origin: [-3, 7, 1] })
  frame()
  const pass = gpu.computePasses.at(-1)!.commands
  assert.deepEqual(
    pass.slice(0, 3).map(([name]) => name),
    ['setPipeline', 'setBindGroup', 'dispatchWorkgroupsIndirect'],
  )
  const [[, [first]]] = pass
  assert.equal((first as { entryPoint: string }).entryPoint, 'reframe', 'first in the pass')
  // Where they stood when the space switched: the emitter moved since, and carries them.
  const stood = (slot: number) =>
    worldOf(pool, at(slot)).map((x, a) => x - pool.origin[a] + [2, 3, 4][a])
  near([0, 2].flatMap(stood), world.flat(), 'where they stood')
  const going = rotateByQuaternion(new Float64Array(3), TURN, at(2)[4], at(2)[5], at(2)[6])
  near([...going], [0, 0, 2], 'its velocity turned alone')
  assert.deepEqual([...at(1)], SLOTS[1], 'a dead one left')
  assert.deepEqual([...at(3)], SLOTS[3], 'one past the window left')
  emitter.burst(1)
  frame()
  const entries = entriesOf(gpu)
  assert.deepEqual(
    [entries.filter((entry) => entry === 'reframe').length, entries.at(-1)],
    [1, 'bound'],
    'once: the next image steps it as it stands',
  )
  // Back to world space where the emitter took them: that switch alone re-expressed.
  const carried = [0, 2].flatMap((slot) => worldOf(pool, at(slot)))
  emitter.update({ space: 'world' })
  frame()
  near(
    [0, 2].flatMap((slot) => worldOf(pool, at(slot))),
    carried,
    'back where they were carried',
  )
})

test('WebGPU: a switch made before the pool held a particle is owed to none; the next is re-expressed alone', async () => {
  const { emitter, pool, frame, at } = await reframing((made) => made.update({ space: 'local' }))
  const world = [0, 2].map((slot) => worldOf(pool, SLOTS[slot]))
  emitter.update({ space: 'world' })
  frame()
  assert.deepEqual([...pool.anchor], [5, 1, -2], 'anchored where the emitter stands')
  near(
    [0, 2].flatMap((slot) => worldOf(pool, at(slot))),
    world.flat(),
    'where they stood',
  )
})
