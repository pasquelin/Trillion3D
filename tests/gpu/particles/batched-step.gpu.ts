// Pools batched (#1286) on a real GPU, through the engine's own step (`createWebgpuParticles`):
// pools of several sets of modules stepped together in one arena — one plan, one dispatch of
// windows and one of births a set, one bound a round, folded by subgroup where the device has
// them — end as each stepped alone in an arena of its own, bit for bit, their windows and their
// slots read back from the arenas' states; and each pool drawn alone from its place in the shared
// arena — its member's window, its slots from its first (`writePlaceDraw`) — paints the image it
// paints drawn from an arena of its own, byte for byte. No time passes until every pool's programs
// landed, so the moment a program lands changes nothing.
//
// Its mutant, seen red on a GPU: `stepWgsl.ts`'s `birthEntry` comparing `emitStart < w` for
// `emitStart <= w`. Pools 0 and 3 share a set of modules; pool 3's bursts start at the workgroup
// after pool 0's births, which the mutant hands to pool 0: pool 3's births are lost together, not
// alone. The plan's mutant (`particle-step.gpu.ts`) turns it red too. The draw's mutant:
// `writePlaceDraw(words, kept)` left out of `drawPools` (`webgpuParticleDraw.ts`) — every pool's
// words then name member 0 from slot 0, and each pool past the first draws the first's particles
// together, its own alone.
//
//   node bench/dawn/proofs.ts tests/gpu/particles/batched-step.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { ParticleEmitter } from '../../../packages/sdk-core/src/modules/particles/kit.fixture.ts'
import type { ParticleEmitterSpec } from '../../../packages/sdk-core/src/modules/particles/index.ts'
import {
  createWebgpuParticles,
  slotsOf,
} from '../../../packages/sdk-browser/src/modules/particles/gpu/kit.fixture.ts'
import {
  BATCHED,
  instancesOf,
  placeOf,
} from '../../../packages/sdk-browser/src/modules/particles/batched/kit.fixture.ts'
import type { ParticlePool } from '../../../packages/sdk-core/src/modules/particles/engine.ts'
import { HDR_FORMAT } from '../../../packages/sdk-browser/src/scene/targetFormats.ts'
import { NO_GATE } from '../../../packages/sdk-browser/src/lighting/deferred/gatedDevice.fixture.ts'
import { readTexture } from '../../kit/device/computeReadback.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'

const IMAGES = 40
/** The image's side, its view a reversed-depth perspective from (0, 0, 5) down −z, 28° wide — a
 *  disc of the default half width, 0.1 m, five pixels across at the origin: pool 4's particles,
 *  which its speed over life holds where they are born, all stand on the image's centre, a pixel's
 *  corner, which a 90° view's disc of 1.3 pixels left without a pixel's centre inside it —, and
 *  the camera's world matrix there. */
const SIDE = 64,
  VIEW_PROJ = [4, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 5],
  WORLD = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1]

/** Each of `pools` drawn alone by `particles` on `device` into a target of its own, the scene's
 *  depth the far plane: its bytes, none drawn for a pool with no live particle. Each look's program
 *  is waited for. */
async function drawnAlone(
  device: GPUDevice,
  particles: ReturnType<typeof createWebgpuParticles>,
  pools: readonly ParticlePool[],
) {
  const { RENDER_ATTACHMENT, COPY_SRC, TEXTURE_BINDING } = GPUTextureUsage
  const texture = (format: GPUTextureFormat, usage: number) =>
    device.createTexture({ size: [SIDE, SIDE], format, usage })
  const depth = texture('depth32float', RENDER_ATTACHMENT | TEXTURE_BINDING).createView()
  const images: number[][] = []
  for (const pool of pools) {
    const target = texture(HDR_FORMAT, RENDER_ATTACHMENT | COPY_SRC),
      size = [SIDE, SIDE]
    for (let tries = 0, draws = 0; pool.liveFor > 0 && !draws; tries++) {
      if (tries > 500) throw new Error('the particle draw never compiled')
      const encoder = device.createCommandEncoder()
      const view = { encoder, target: target.createView(), depth, size, eye: [0, 0, 5] }
      draws = particles.draw([pool], { ...view, viewProj: VIEW_PROJ, world: WORLD, gate: NO_GATE })
      device.queue.submit([encoder.finish()])
      if (!draws) await new Promise((done) => setTimeout(done, 10))
    }
    images.push([...(await readTexture(device, target, 8))])
  }
  return images
}

/** The engine's step of `specs` on `device`: a burst for each first, stepped once every program
 *  landed — no time passing before —, then `IMAGES` images of a sixtieth, a burst for the pools of
 *  no rate every seventh; the bytes of its newest arena state, and each pool's image drawn alone
 *  (`drawnAlone`). */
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
  const images = await drawnAlone(device, particles, pools)
  const state = states.at(-1)!
  const bytes = new Uint8Array((await readGpuBuffer(device, state, state.size))!.buffer)
  device.createBuffer = create
  particles.dispose()
  return { bytes: Array.from(bytes), images, failures }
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
    const [drawn, apart] = [all.images[member], alone[member].images[0]]
    assert.ok(member === 3 || drawn.some((byte) => byte !== 0), `pool ${member} paints`)
    assert.deepEqual(drawn, apart, `pool ${member}'s image drawn from its place on ${adapter}`)
  })
})
