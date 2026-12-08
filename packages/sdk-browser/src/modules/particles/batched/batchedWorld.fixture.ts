// The world the arenas' proofs run (`batched.test.ts`, `arenas.test.ts`, `skippedTime.test.ts`,
// `drawPlace.test.ts`, the allocation proofs): pools on the fake device, their step kernels
// replayed through the shipped programs where it runs them (`fakeParticleStep.ts`), each image
// stepped and drawn; the pools the batched step's proofs run, here and on a GPU
// (`batched-step.gpu.ts`); the bytes a pool holds in its arena; the entries of the last image's
// step words, a pool's found by its seed; and the draws of its last draw pass.
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  writtenBytes,
  type FakeDeviceOptions,
} from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { particleKernel } from '../../../../../../tests/kit/fakeDevice/fakeParticleStep.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import type { ParticlePool } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { PARTICLE_DRAW_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { createWebgpuParticles } from '../gpu/webgpuParticles.ts'
import { ARENA_HEAD_BYTES, WINDOW_BYTES } from '../gpu/stateWgsl.ts'
import { PARTICLE_BYTES } from '../gpu/arena.ts'
import { STEP } from '../gpu/stepLayout.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'

/** The view every image of the world sees: the identity, from the origin. */
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const SEEN = { viewProj: IDENTITY, eye: [0, 0, 0], time: 0, world: IDENTITY, gate: NO_GATE }

/** Emitters of several sets of modules — a drag and a wind, a curl noise, a speed curve, a mesh
 *  shape —, rates, bursts and a warm-up of many steps; their slots fit one arena's first room. */
export const BATCHED: readonly ParticleEmitterSpec[] = [
  { capacity: 100, rate: 300, lifetime: 0.3, seed: 1 },
  { capacity: 70, rate: 200, lifetime: [0.1, 0.4], drag: 2, wind: {}, seed: 2 },
  { capacity: 130, rate: 500, lifetime: 0.2, curlNoise: { strength: 3 }, seed: 3 },
  { capacity: 64, lifetime: 1, seed: 4 },
  {
    capacity: 90,
    rate: 100,
    lifetime: 0.5,
    warmup: 0.4,
    speedOverLife: [{ at: 1, value: 0 }],
    seed: 5,
  },
  {
    capacity: 50,
    rate: 150,
    lifetime: 0.25,
    shape: { kind: 'mesh', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] },
    seed: 6,
  },
]

/** A pool of 64 that fills and wraps its ring within a few images, seeded `seed`, `more` its own. */
export const busy = (
  seed: number,
  more: Partial<ParticleEmitterSpec> = {},
): ParticleEmitterSpec => ({
  ...{ capacity: 64, rate: 600, lifetime: 0.5, seed },
  ...more,
})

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
      ...{ viewProj: IDENTITY, world: IDENTITY, eye: [0, 0, 0], gate: NO_GATE },
    })
    gpu.device.queue.submit([encoder.finish()])
    return draws
  }
  const states = () =>
    gpu.buffers
      .filter((held) => held.label?.endsWith(' arena state') && !gpu.destroyed.includes(held))
      .map((held) => (held as unknown as { data: Uint8Array }).data)
  const state = () => states().at(-1)!
  return { gpu, particles, emitters, pools, frame, state, states }
}

/** A world of pools on the fake device (`world`). */
export type World = ReturnType<typeof world>

/** The window and the slots of a pool of `capacity` among `bytes`, its arena's state, as member
 *  `member` from slot `base`: the bytes of each. */
export const placeOf = (
  bytes: Uint8Array | readonly number[],
  capacity: number,
  member: number,
  base: number,
) => ({
  window: Array.from(bytes.slice(member * WINDOW_BYTES, member * WINDOW_BYTES + 20)),
  slots: Array.from(
    bytes.slice(
      ARENA_HEAD_BYTES + base * PARTICLE_BYTES,
      ARENA_HEAD_BYTES + (base + capacity) * PARTICLE_BYTES,
    ),
  ),
})

/** The instances a window holds, from its bytes `window` (`placeOf`): its live slots' span. */
export const instancesOf = (window: readonly number[]) =>
  new Uint32Array(Uint8Array.from(window).buffer)[1]

/** Asserts that the place `got` holds what `want` holds, window and slots, and that it lives
 *  unless it `mayDie`; `what` names it. */
export function samePlace(
  got: ReturnType<typeof placeOf>,
  want: ReturnType<typeof placeOf>,
  what: string,
  mayDie = false,
) {
  assert.deepEqual(got.window, want.window, `${what}'s window`)
  assert.ok(instancesOf(got.window) > 0 || mayDie, `${what} lives`)
  assert.deepEqual(got.slots, want.slots, `${what}'s slots`)
}

/** Lands the programs of `worlds`, `born` born in each pool of no rate at the first image. */
export async function land(worlds: readonly World[], born = 0) {
  for (let i = 0; i < 4; i++, await tick()) for (const made of worlds) made.frame(i ? 0 : born)
}

/** The words of the last image's steps on `gpu` past its first round's sets' heads: each pool's
 *  entry, `STEP.words` apart. */
export function lastEntries(gpu: ReturnType<typeof fakeDevice>) {
  const steps = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith(' steps')).at(-1)!
  return new Uint32Array(writtenBytes(steps).slice().buffer).subarray(STEP.words)
}

/** The slot of `words` from word `at`, as unsigned integers and as floats. */
function slotOf(words: Uint32Array, at: number) {
  const uints = words.subarray(at, at + STEP.words)
  return { uints, floats: new Float32Array(uints.buffer, uints.byteOffset, STEP.words) }
}

/** The entry of the last image's steps on `gpu` that steps the pool seeded `seed`: its words as
 *  unsigned integers and as floats. */
export function entryOf(gpu: ReturnType<typeof fakeDevice>, seed: number) {
  const words = lastEntries(gpu)
  for (let at = 0; at + STEP.words <= words.length; at += STEP.words)
    if (words[at + STEP.at.seed] === seed && words[at + STEP.at.capacity] > 0)
      return slotOf(words, at)
  return assert.fail(`pool ${seed} not stepped`)
}

/** The last slot of the last image's steps on `gpu` — a sort's, where one sorts —: its words as
 *  unsigned integers and as floats. */
export function lastSlotOf(gpu: ReturnType<typeof fakeDevice>) {
  const words = lastEntries(gpu)
  return slotOf(words, words.length - STEP.words)
}

/** Where the last image's steps on `gpu` step the pool seeded `seed`: its member and the first of
 *  its slots. */
export function placedOf(gpu: ReturnType<typeof fakeDevice>, seed: number) {
  const { uints } = entryOf(gpu, seed)
  return { member: uints[STEP.at.member], base: uints[STEP.at.base] }
}

/** `pool`'s window and slots in `made`'s newest arena state, where the last image stepped it. */
export function poolBytes(made: World, pool: ParticlePool) {
  const { member, base } = placedOf(made.gpu, pool.seed)
  return placeOf(made.state(), pool.capacity, member, base)
}

/** The commands of the last particle draw pass on `gpu`. */
export const lastDrawCommands = (gpu: ReturnType<typeof fakeDevice>) =>
  gpu.passes.filter(({ label }) => label === PARTICLE_DRAW_PASS).at(-1)!.commands

/** Each draw of the last particle draw pass on `gpu`: the group set at 0 before it — the pool's
 *  words at binding 0, its arena's state at 1 —, the buffer its arguments are read from and their
 *  offset. */
export function lastDraws(gpu: ReturnType<typeof fakeDevice>) {
  const draws: { group: GPUBindGroupDescriptor; read: unknown; offset: number }[] = []
  let group: GPUBindGroupDescriptor | undefined
  for (const [name, args] of lastDrawCommands(gpu)) {
    if (name === 'setBindGroup' && args[0] === 0) group = args[1] as GPUBindGroupDescriptor
    if (name === 'drawIndirect')
      draws.push({ group: group!, read: args[0], offset: args[1] as number })
  }
  return draws
}
