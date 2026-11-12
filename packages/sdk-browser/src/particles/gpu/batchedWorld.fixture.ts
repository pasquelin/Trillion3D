// The world the arenas' proofs run (`batched.test.ts`, `arenas.test.ts`): pools on the fake device,
// their step kernels replayed through the shipped programs where it runs them
// (`fakeParticleStep.ts`), each image stepped and drawn, and the bytes a pool holds in its arena.
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeDeviceOptions } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { particleKernel } from '../../../../../tests/kit/fakeDevice/fakeParticleStep.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../sdk-core/src/fluids/emitter.ts'
import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { ARENA_HEAD_BYTES, WINDOW_BYTES } from './stateWgsl.ts'
import { PARTICLE_BYTES } from './arena.ts'

/** The view every image of the world sees: the identity, from the origin. */
export const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const SEEN = { viewProj: IDENTITY, eye: [0, 0, 0], time: 0, world: IDENTITY }

/** A world of `specs` on a fake device of `limits` whose particle kernels run (`particleKernel`)
 *  where it `runs`: `frame(burst, order)` steps and draws an image — a burst given each pool of no
 *  rate, the pools in `order` —; `states()` are the bytes of every arena state made and not given
 *  back, the oldest first — one grown leaves the one it grew from among them until the retired are
 *  destroyed —, `state()` the newest's. */
export function world(
  specs: readonly ParticleEmitterSpec[],
  runs = true,
  limits?: FakeDeviceOptions['limits'],
) {
  const gpu = fakeDevice({ ...(runs && { kernel: particleKernel }), ...(limits && { limits }) })
  const particles = createWebgpuParticles(gpu.device, (error) => assert.fail(String(error)))
  const emitters = specs.map((spec) => new ParticleEmitter(spec))
  const pools = emitters.map(({ pool }) => pool)
  const target = {} as GPUTextureView
  const frame = (burst = 0, order: readonly ParticlePool[] = pools) => {
    for (const emitter of emitters) {
      emitter.pool.advance(1 / 60)
      if (burst && !emitter.pool.spawn.rate) emitter.burst(burst)
    }
    const encoder = gpu.device.createCommandEncoder()
    particles.run(order, encoder, SEEN)
    const draws = particles.draw(order, {
      ...{ encoder, target, depth: target, size: [8, 8] },
      ...{ viewProj: IDENTITY, world: IDENTITY, eye: [0, 0, 0] },
    })
    gpu.device.queue.submit([encoder.finish()])
    return draws
  }
  const states = () =>
    gpu.buffers
      .filter((held) => held.label.endsWith(' arena state') && !gpu.destroyed.includes(held))
      .map((held) => (held as unknown as { data: Uint8Array }).data)
  const state = () => states().at(-1)!
  return { gpu, particles, emitters, pools, frame, state, states }
}

/** `pool`'s window and slots among `bytes`, its arena's state, as member `member` from slot
 *  `base`. */
export const placeOf = (bytes: Uint8Array, pool: ParticlePool, member: number, base: number) => ({
  window: Array.from(bytes.subarray(member * WINDOW_BYTES, member * WINDOW_BYTES + 20)),
  slots: Array.from(
    bytes.subarray(
      ARENA_HEAD_BYTES + base * PARTICLE_BYTES,
      ARENA_HEAD_BYTES + (base + pool.capacity) * PARTICLE_BYTES,
    ),
  ),
})
