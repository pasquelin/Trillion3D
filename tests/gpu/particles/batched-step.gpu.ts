// Pools batched (#1286) on a real GPU, through the engine's own step (`createWebgpuParticles`):
// pools of several sets of modules stepped together in one arena — one plan, one dispatch of
// windows and one of births a set, one bound a round, folded by subgroup where the device has
// them — end as each stepped alone in an arena of its own, bit for bit, their windows and their
// slots read back from the arenas' states. No time passes until every pool's programs landed, so
// the moment a program lands changes nothing.
//
// Its mutant, seen red on a GPU: `stepWgsl.ts`'s `birthEntry` comparing `emitStart < w` for
// `emitStart <= w`. Pools 0 and 3 share a set of modules; pool 3's bursts start at the workgroup
// after pool 0's births, which the mutant hands to pool 0: pool 3's births are lost together, not
// alone. The plan's mutant (`particle-step.gpu.ts`) turns it red too.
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
import { slotsOf } from '../../../packages/sdk-browser/src/particles/gpu/arenas.ts'
import {
  BATCHED,
  instancesOf,
  placeOf,
} from '../../../packages/sdk-browser/src/particles/gpu/batchedWorld.fixture.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'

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

/** The pools of `BATCHED` stepped together, then each alone, on one device. */
async function together() {
  const gpu = await openGpuDevice()
  if (!gpu) throw new Error('no WebGPU adapter')
  const all = await stepped(gpu.device, BATCHED)
  const alone = []
  for (const spec of BATCHED) alone.push(await stepped(gpu.device, [spec]))
  const adapter = (await gpu.fermer()).court
  return { adapter, all, alone, errors: gpu.errors }
}

test('pools stepped together in one dispatch a set end as each stepped alone, bit for bit', async () => {
  const { adapter, all, alone, errors } = await runOnDawn(together, undefined)
  const failed = [...errors, ...all.failures, ...alone.flatMap(({ failures }) => failures)]
  assert.deepEqual(failed, [], `WebGPU errors on ${adapter}`)
  let base = 0
  BATCHED.forEach(({ capacity }, member) => {
    const got = placeOf(all.bytes, capacity, member, base),
      want = placeOf(alone[member].bytes, capacity, 0, 0)
    assert.deepEqual(got.window, want.window, `pool ${member}'s window on ${adapter}`)
    assert.ok(instancesOf(got.window) > 0 || member === 3)
    assert.deepEqual(got.slots, want.slots, `pool ${member}'s slots on ${adapter}`)
    base += slotsOf(capacity)
  })
})
