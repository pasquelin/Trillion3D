// A pool reshaped while it lives (`poolReshape.ts`, `arenas.ts`), as Niagara reallocates an
// emitter's data in place: another capacity a room of that size in its arena, the newest live
// particles carried to the slots their births name and the ring going on where it stood, the carry
// retired — never destroyed under the image that copies through it —; other births an image, no
// buffer made; a capacity no arena binds refused by name, the place kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { ParticleEmitter } from '../../../../sdk-core/src/fluids/emitter.ts'
import { PARTICLE_FLOATS } from '../../../../sdk-core/src/fluids/particles.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { ARENA_HEAD_BYTES, WINDOW_BYTES } from './stateWgsl.ts'
import { PARTICLE_BYTES, slotAt } from './arena.ts'
import { STEP } from './stepLayout.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'

type Gpu = ReturnType<typeof fakeDevice>

/** The live buffers of `gpu` labelled `name`, the newest last. */
const buffersOf = (gpu: Gpu, name: string) =>
  gpu.buffers.filter(
    (made) => made.label === `${PARTICLES_PASS} ${name}` && !gpu.destroyed.includes(made),
  )

/** The pool's place in its arena's state, the one pool of it, its first slot the arena's first:
 *  its window, then each slot's particle. */
function stateOf(gpu: Gpu) {
  const { data } = buffersOf(gpu, 'arena state').at(-1)!
  const floats = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  const head = new Uint32Array(data.buffer, data.byteOffset, WINDOW_BYTES / 4)
  const first = ARENA_HEAD_BYTES / 4
  const slot = (at: number) =>
    floats.subarray(first + at * PARTICLE_FLOATS, first + (at + 1) * PARTICLE_FLOATS)
  return { head, slot }
}

/** A pool of `capacity` living long on `gpu`, its programs landed, `born` births taken (`frame`
 *  steps an image), each slot then written as the GPU would hold its newest birth, tagged by its
 *  number in its colour. */
async function bornPool(capacity: number, born: number, limits?: Record<string, number>) {
  const heard: unknown[] = []
  const gpu = fakeDevice(limits && { limits })
  const particles = createWebgpuParticles(gpu.device, (error) => heard.push(error))
  const emitter = new ParticleEmitter({ capacity, lifetime: 100, speed: 0 })
  const frame = () => {
    emitter.pool.advance(1 / 60)
    const encoder = gpu.device.createCommandEncoder()
    particles.run([emitter.pool], encoder)
    return encoder
  }
  // Time asked ahead moves it: its programs compile, and land.
  for (let i = 0; i < 3; i++, await tick()) {
    emitter.advance(0.01)
    frame()
  }
  for (let left = born; left > 0; left -= capacity) {
    emitter.burst(Math.min(left, capacity))
    frame()
  }
  const { head, slot } = stateOf(gpu)
  head.set([4, Math.min(born, capacity), 0, 0, 0])
  for (let at = 0; at < Math.min(born, capacity); at++) {
    const birth = born - 1 - ((born - 1 - at) % capacity)
    slot(at).set([0, 0, 0, 0, 0, 0, 0, 100, 1, 1, 0, 0, birth, 0, 0, 1])
  }
  return { gpu, emitter, frame, heard }
}

/** The births tagged in the pool's first `slots` slots, a dead slot's -1. */
const births = (gpu: Gpu, slots: number) => {
  const { slot } = stateOf(gpu)
  return Array.from({ length: slots }, (_, at) => (slot(at)[7] > 0 ? slot(at)[12] : -1))
}

/** The window the pool's head holds, `[first, instances]`, and the dispatch last written. */
const windowOf = (gpu: Gpu) => {
  const { head } = stateOf(gpu)
  const args = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith('arena dispatches')).at(-1)
  return [head[4], head[1], ...new Uint32Array(writtenBytes(args!).slice().buffer)]
}

/** The words of the last image's step of the pool: the entry after its round's sets' heads. */
function stepped(gpu: Gpu) {
  const steps = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith(' steps')).at(-1)!
  return new Uint32Array(writtenBytes(steps).slice().buffer).subarray(STEP.words)
}

test('WebGPU: another capacity keeps the newest live particles at the slots their births name', async () => {
  const { gpu, emitter, frame, heard } = await bornPool(8, 13)
  assert.deepEqual(births(gpu, 8), [8, 9, 10, 11, 12, 5, 6, 7], 'thirteen born, the ring wrapped')
  const [copied, cleared] = [gpu.copies.length, gpu.clears.length]
  emitter.update({ capacity: 5 })
  frame()
  assert.deepEqual(births(gpu, 5), [10, 11, 12, 8, 9], 'the newest five, each at its birth’s slot')
  assert.deepEqual(
    gpu.copies.slice(copied).map(({ size }) => size / PARTICLE_BYTES),
    [5, 2, 3],
    'five slots carried out in one run, in in two: no ring wraps inside a run',
  )
  assert.deepEqual(
    gpu.clears.slice(cleared).map(({ offset, size }) => [offset, size]),
    [[slotAt(0), 64 * PARTICLE_BYTES]],
    'its room cleared between: a slot carried nothing into is dead',
  )
  assert.deepEqual(windowOf(gpu), [0, 5, 1, 1, 1], 'wrapped: the whole ring, one workgroup')
  const [carry] = buffersOf(gpu, 'carry')
  assert.ok(carry, 'retired: the image copying through it still names it')
  destroyRetired(gpu.device)
  assert.ok(gpu.destroyed.includes(carry), 'given back once the image is submitted')
  emitter.update({ capacity: 12 })
  frame()
  assert.deepEqual(births(gpu, 12), [12, -1, -1, -1, -1, -1, -1, -1, 8, 9, 10, 11])
  assert.deepEqual(windowOf(gpu), [0, 12, 1, 1, 1], 'wrapped round the larger ring')
  emitter.burst(2)
  frame()
  const words = stepped(gpu)
  assert.deepEqual(
    [words[STEP.at.first], words[STEP.at.count], words[STEP.at.capacity], words[STEP.at.born]],
    [1, 2, 12, 13],
    'the next births where the ring stood: slot 13 mod 12',
  )
  assert.deepEqual(heard, [])
})

test('WebGPU: a ring not yet round keeps its births where they lie; one grown keeps its window', async () => {
  const { gpu, emitter, frame } = await bornPool(8, 3)
  emitter.update({ capacity: 16 })
  frame()
  assert.deepEqual(births(gpu, 4), [0, 1, 2, -1])
  assert.deepEqual(windowOf(gpu), [0, 3, 1, 1, 1])
  emitter.update({ capacity: 2 })
  frame()
  assert.deepEqual(
    [births(gpu, 2), windowOf(gpu)],
    [
      [2, 1],
      [0, 2, 1, 1, 1],
    ],
  )
})

test('WebGPU: a ring grown keeps the window its births span, ending at its last slot', async () => {
  const { gpu, emitter, frame } = await bornPool(4, 8)
  emitter.update({ capacity: 8 })
  frame()
  assert.deepEqual(births(gpu, 8), [-1, -1, -1, -1, 4, 5, 6, 7])
  assert.deepEqual(windowOf(gpu), [4, 4, 1, 1, 1], 'slots 4 to 7, not the whole ring')
})

test('WebGPU: other births an image make no buffer: its arena’s partial windows hold births up to its capacity', async () => {
  const { gpu, emitter, frame } = await bornPool(256, 40)
  const made = gpu.buffers.length
  emitter.update({ emitPerFrame: 100 })
  frame()
  assert.equal(gpu.buffers.length, made, 'nothing made')
  assert.deepEqual(births(gpu, 2), [0, 1], 'its particles kept')
  assert.equal(emitter.pool.emitPerFrame, 100)
  emitter.update({ capacity: 128 })
  assert.equal(emitter.pool.emitPerFrame, 100, 'one set by hand stays')
  assert.throws(() => emitter.update({ capacity: 64, rate: 9 }), /^Error: PARTICLE_EMISSION/)
  assert.deepEqual(
    [emitter.pool.capacity, emitter.pool.spawn.rate],
    [128, undefined],
    'refused whole',
  )
  emitter.update({ capacity: 64, emitPerFrame: undefined })
  assert.equal(emitter.pool.emitPerFrame, 64, 'none set: as many as it holds')
})

test('WebGPU: a capacity past what one arena binds is refused by name, the place kept; one it binds is taken again', async () => {
  const limits = {
    maxStorageBufferBindingSize: ARENA_HEAD_BYTES + 64 * PARTICLE_BYTES,
    maxBufferSize: 1 << 20,
  }
  const { gpu, emitter, frame, heard } = await bornPool(8, 3, limits)
  const state = buffersOf(gpu, 'arena state').at(-1)
  emitter.update({ capacity: 100 })
  frame()
  assert.deepEqual(heard.map(String), [
    "Error: PARTICLE_CAPACITY: 100 particles, past the device's binding",
  ])
  assert.deepEqual([buffersOf(gpu, 'arena state').at(-1), emitter.pool.refused], [state, true])
  emitter.update({ capacity: 4 })
  frame()
  assert.deepEqual([births(gpu, 4), emitter.pool.refused], [[0, 1, 2, -1], false])
})
