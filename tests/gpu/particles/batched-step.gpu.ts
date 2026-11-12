// Pools batched (#1286) on a real GPU, through the engine's own step (`createWebgpuParticles`):
// pools of several sets of modules stepped together in one arena — one plan, one dispatch of
// windows and one of births a set, one bound a round, folded by subgroup where the device has
// them — end as each stepped alone in an arena of its own, bit for bit, their windows and their
// slots read back from the arenas' states. No time passes until every pool's programs landed, so
// the moment a program lands changes nothing.
//
//   node bench/dawn/proofs.ts tests/gpu/particles/batched-step.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../packages/sdk-core/src/fluids/emitter.ts'
import { createWebgpuParticles } from '../../../packages/sdk-browser/src/particles/gpu/webgpuParticles.ts'
import {
  ARENA_HEAD_BYTES,
  WINDOW_BYTES,
} from '../../../packages/sdk-browser/src/particles/gpu/stateWgsl.ts'
import { PARTICLE_BYTES } from '../../../packages/sdk-browser/src/particles/gpu/arena.ts'
import { slotsOf } from '../../../packages/sdk-browser/src/particles/gpu/arenas.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'

/** Emitters of several sets of modules — a drag and a wind, a curl noise, a speed curve, a mesh
 *  shape —, rates, bursts and a warm-up of many steps; their slots fit one arena's first room. */
const SPECS: ParticleEmitterSpec[] = [
  { capacity: 100, rate: 300, lifetime: 0.3, seed: 1 },
  { capacity: 70, rate: 200, lifetime: [0.1, 0.4], drag: 2, wind: {}, seed: 2 },
  { capacity: 130, rate: 500, lifetime: 0.2, curlNoise: { strength: 3 }, seed: 3 },
  { capacity: 64, lifetime: 1, seed: 4 },
  {
    ...{ capacity: 90, rate: 100, lifetime: 0.5, warmup: 0.4 },
    ...{ speedOverLife: [{ at: 1, value: 0 }], seed: 5 },
  },
  {
    capacity: 50,
    rate: 150,
    lifetime: 0.25,
    shape: { kind: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] },
    seed: 6,
  },
]
const IMAGES = 40

/** The engine's step of `specs` on `device`: a burst for each first, stepped once every program
 *  landed — no time passing before —, then `IMAGES` images of a sixtieth, a burst for the pools of
 *  no rate every seventh; the bytes of its newest arena state. */
async function stepped(device: GPUDevice, specs: readonly ParticleEmitterSpec[]) {
  const states: GPUBuffer[] = [],
    failures: string[] = []
  const create = device.createBuffer.bind(device)
  device.createBuffer = (descriptor) => {
    const made = create(descriptor)
    if (descriptor.label?.endsWith(' arena state')) states.push(made)
    return made
  }
  const particles = createWebgpuParticles(device, (error) => failures.push(String(error)))
  const emitters = specs.map((spec) => new ParticleEmitter(spec)),
    pools = emitters.map(({ pool }) => pool)
  const image = () => {
    const encoder = device.createCommandEncoder()
    particles.run(pools, encoder)
    device.queue.submit([encoder.finish()])
  }
  for (const emitter of emitters) emitter.burst(10)
  for (let tries = 0; pools.some((pool) => pool.staged > 0); tries++) {
    if (tries > 500) throw new Error('the particle step never compiled')
    image()
    await new Promise((done) => setTimeout(done, 10))
  }
  for (let at = 0; at < IMAGES; at++) {
    for (const emitter of emitters) {
      emitter.pool.advance(1 / 60)
      if (at % 7 === 0 && !emitter.pool.spawn.rate) emitter.burst(40)
    }
    image()
  }
  const state = states.at(-1)!
  const bytes = new Uint8Array((await readGpuBuffer(device, state, state.size))!.buffer)
  device.createBuffer = create
  particles.dispose()
  return { bytes: Array.from(bytes), failures }
}

/** The pools stepped together, then each alone, on one device. */
async function together() {
  const gpu = await openGpuDevice()
  if (!gpu) throw new Error('no WebGPU adapter')
  const all = await stepped(gpu.device, SPECS)
  const alone = []
  for (const spec of SPECS) alone.push(await stepped(gpu.device, [spec]))
  const adapter = (await gpu.fermer()).court
  return { adapter, all, alone, errors: gpu.errors }
}

/** A pool of `capacity`'s window and slots among `bytes`, as member `member` from slot `base`. */
const placeOf = (bytes: readonly number[], capacity: number, member: number, base: number) => ({
  window: bytes.slice(member * WINDOW_BYTES, member * WINDOW_BYTES + 20),
  slots: bytes.slice(
    ARENA_HEAD_BYTES + base * PARTICLE_BYTES,
    ARENA_HEAD_BYTES + (base + capacity) * PARTICLE_BYTES,
  ),
})

test('pools stepped together in one dispatch a set end as each stepped alone, bit for bit', async () => {
  const { adapter, all, alone, errors } = await runOnDawn(together, undefined)
  const failed = [...errors, ...all.failures, ...alone.flatMap(({ failures }) => failures)]
  assert.deepEqual(failed, [], `WebGPU errors on ${adapter}`)
  let base = 0
  SPECS.forEach(({ capacity }, member) => {
    const got = placeOf(all.bytes, capacity, member, base),
      want = placeOf(alone[member].bytes, capacity, 0, 0)
    assert.deepEqual(got.window, want.window, `pool ${member}'s window on ${adapter}`)
    assert.ok(new Uint32Array(Uint8Array.from(got.window).buffer)[1] > 0 || member === 3)
    assert.deepEqual(got.slots, want.slots, `pool ${member}'s slots on ${adapter}`)
    base += slotsOf(capacity)
  })
})
