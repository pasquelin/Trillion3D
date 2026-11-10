// A pool reshaped while it lives (`poolReshape.ts`), as Niagara reallocates an emitter's data in
// place: another capacity a state of that size, the newest live particles copied to the slots their
// births name and the ring going on where it stood, the old state retired — never destroyed under
// the image that copies from it —; other births an image, new partial windows alone; a capacity the
// device does not bind refused by name, the state kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { ParticleEmitter } from '../../../../sdk-core/src/fluids/emitter.ts'
import { PARTICLE_FLOATS } from '../../../../sdk-core/src/fluids/particles.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { PARTICLE_STATE_HEAD } from './particlesWgsl.ts'
import { STEP } from './stepLayout.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'

type Gpu = ReturnType<typeof fakeDevice>

/** The live buffers of `gpu` labelled `name`, the newest last. */
const buffersOf = (gpu: Gpu, name: string) =>
  gpu.buffers.filter(
    (made) => made.label === `${PARTICLES_PASS} ${name}` && !gpu.destroyed.includes(made),
  )

/** The pool's state's words: its window, then each slot's particle. */
function stateOf(gpu: Gpu) {
  const { data } = buffersOf(gpu, 'state').at(-1)!
  const floats = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4)
  const head = new Uint32Array(data.buffer, data.byteOffset, PARTICLE_STATE_HEAD / 4)
  const first = PARTICLE_STATE_HEAD / 4
  const slot = (at: number) =>
    floats.subarray(first + at * PARTICLE_FLOATS, first + (at + 1) * PARTICLE_FLOATS)
  return { head, slot, slots: (data.byteLength - PARTICLE_STATE_HEAD) / 4 / PARTICLE_FLOATS }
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

/** The births tagged in the state's slots, a dead slot's -1. */
const births = (gpu: Gpu) => {
  const { slot, slots } = stateOf(gpu)
  return Array.from({ length: slots }, (_, at) => (slot(at)[7] > 0 ? slot(at)[12] : -1))
}

/** The window the state's head holds, `[first, instances]`, and the dispatch last written. */
const windowOf = (gpu: Gpu) => {
  const { head } = stateOf(gpu)
  const args = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith('window dispatch')).at(-1)
  return [head[4], head[1], ...new Uint32Array(writtenBytes(args!).slice().buffer)]
}

test('WebGPU: another capacity keeps the newest live particles at the slots their births name', async () => {
  const { gpu, emitter, frame, heard } = await bornPool(8, 13)
  const was = buffersOf(gpu, 'state').at(-1)!
  assert.deepEqual(births(gpu), [8, 9, 10, 11, 12, 5, 6, 7], 'thirteen born, the ring wrapped')
  const copied = gpu.copies.length
  emitter.update({ capacity: 5 })
  frame()
  assert.deepEqual(births(gpu), [10, 11, 12, 8, 9], 'the newest five, each at its birth’s slot')
  assert.deepEqual(
    gpu.copies.slice(copied).map(({ size }) => size / PARTICLE_FLOATS / 4),
    [2, 3],
    'five slots copied, in two runs neither ring wraps inside',
  )
  assert.deepEqual(windowOf(gpu), [0, 5, 1, 1, 1], 'wrapped: the whole ring, one workgroup')
  assert.ok(!gpu.destroyed.includes(was), 'retired: the image copying from it still names it')
  destroyRetired(gpu.device)
  assert.ok(gpu.destroyed.includes(was), 'given back once the image is submitted')
  emitter.update({ capacity: 12 })
  frame()
  assert.deepEqual(births(gpu), [12, -1, -1, -1, -1, -1, -1, -1, 8, 9, 10, 11])
  assert.deepEqual(windowOf(gpu), [0, 12, 1, 1, 1], 'wrapped round the larger ring')
  emitter.burst(2)
  frame()
  const steps = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith(' steps')).at(-1)!
  const words = new Uint32Array(writtenBytes(steps).slice().buffer)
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
  assert.deepEqual(births(gpu).slice(0, 4), [0, 1, 2, -1])
  assert.deepEqual(windowOf(gpu), [0, 3, 1, 1, 1])
  emitter.update({ capacity: 2 })
  frame()
  assert.deepEqual(
    [births(gpu), windowOf(gpu)],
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
  assert.deepEqual(births(gpu), [-1, -1, -1, -1, 4, 5, 6, 7])
  assert.deepEqual(windowOf(gpu), [4, 4, 1, 1, 1], 'slots 4 to 7, not the whole ring')
})

test('WebGPU: other births an image make new partial windows alone, the state and its particles kept', async () => {
  const { gpu, emitter, frame } = await bornPool(256, 40)
  const [state, partials] = ['state', 'partials'].map((name) => buffersOf(gpu, name).at(-1))
  emitter.update({ emitPerFrame: 100 })
  frame()
  assert.equal(buffersOf(gpu, 'state').at(-1), state)
  const remade = buffersOf(gpu, 'partials').at(-1)!
  assert.notEqual(remade, partials)
  assert.equal(remade.size, (4 + 2) * 8, 'the window’s four workgroups, then two of births')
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

test('WebGPU: a capacity past the device’s binding is refused by name, the state kept; one it binds is taken again', async () => {
  const limits = { maxStorageBufferBindingSize: 1024, maxBufferSize: 1 << 20 }
  const { gpu, emitter, frame, heard } = await bornPool(8, 3, limits)
  const state = buffersOf(gpu, 'state').at(-1)
  emitter.update({ capacity: 100 })
  frame()
  assert.deepEqual(heard.map(String), [
    "Error: PARTICLE_CAPACITY: 100 particles, past the device's binding",
  ])
  assert.deepEqual([buffersOf(gpu, 'state').at(-1), emitter.pool.refused], [state, true])
  emitter.update({ capacity: 4 })
  frame()
  assert.deepEqual([births(gpu), emitter.pool.refused], [[0, 1, 2, -1], false])
})
