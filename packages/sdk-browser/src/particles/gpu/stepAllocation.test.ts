// An image that changes nothing allocates nothing (#1286): whatever its pools — plain ones, one
// with a drag, one past a block of slots, a sorted one, a colliding one with the scene's depth, a
// local-space one, one spawned on a mesh and drawn as one, a counted one — and however many arenas
// hold them. The view is turned and moved off the axes and the pools stand off the origin, so the
// numbers an image hands on are fractions. Each case first plays a company of pools of every kind
// and of other options, so every site an image runs has seen them all whatever ran before; then its
// own kind is seen to take its branch in a whole image on the fake device, and its images are
// measured, their writes and commands dropped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { leastHeapGrowth } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { ParticleEmitterSpec } from '../../../../sdk-core/src/fluids/emitter.ts'
import { ARENA_HEAD_BYTES } from './stateWgsl.ts'
import { PARTICLE_BYTES } from './arena.ts'
import { DEPTH_GROUP } from './collisionWgsl.ts'
import type { SeenView } from './stepPlan.ts'
import { world } from './batchedWorld.fixture.ts'

type World = ReturnType<typeof world>
type Look = ReturnType<typeof look>

/** The image's view: a camera turned about the vertical and moved off the origin, a projection
 *  with a depth, the world's clock, the scene's depth and the size the image is drawn in. */
const SEEN: SeenView = {
  viewProj: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0],
  eye: [0.75, 1.5, 4.25],
  time: 12.25,
  world: [0.8, 0, -0.6, 0, 0, 1, 0, 0, 0.6, 0, 0.8, 0, 0.75, 1.5, 4.25, 1],
  depth: {} as GPUTextureView,
  drawn: [8, 8],
}

/** A pool of 64 that fills and wraps its ring within a few images, seeded `seed`. */
const busy = (seed: number, more: Partial<ParticleEmitterSpec> = {}): ParticleEmitterSpec => ({
  ...{ capacity: 64, rate: 600, lifetime: 0.5, seed },
  ...more,
})

/** The seed of the pool the page counts. */
const COUNTED = 8
const TRIANGLE = [0, 0, 0, 1, 0.5, 0, 0, 1, 0.25]
const KINDS = {
  sorted: busy(4, { sort: 'viewDepth', origin: [0.5, 0.25, -2] }),
  colliding: busy(5, { collision: {}, origin: [1.5, 2.25, -3] }),
  local: busy(6, { space: 'local', origin: [1.25, 0.5, -0.75], orientation: [0, 0.6, 0, 0.8] }),
  mesh: busy(7, { shape: { kind: 'mesh', positions: TRIANGLE }, mesh: { positions: TRIANGLE } }),
  counted: busy(COUNTED, { origin: [-0.5, 1, 0.25] }),
}

/** Arenas of 128 slots: two pools of 64 to one. */
const TWO_A_ARENA = { maxStorageBufferBindingSize: ARENA_HEAD_BYTES + 128 * PARTICLE_BYTES }

/** Each case's pools, the device's limits where they are not the default, and what proves a whole
 *  image of them takes their branch (`look`). */
const CASES: {
  name: string
  specs: ParticleEmitterSpec[]
  limits?: Record<string, number>
  took?: (seen: Look, made: World) => boolean
}[] = [
  {
    name: 'plain pools, one with a drag, one past a block of slots',
    specs: [busy(1), busy(2, { drag: 2 }), busy(3, { capacity: 130 })],
  },
  {
    name: 'a sorted pool',
    specs: [KINDS.sorted],
    took: ({ entries }) => entries.includes('sortRange'),
  },
  { name: 'a colliding pool', specs: [KINDS.colliding], took: ({ depth }) => depth },
  { name: 'a local-space pool', specs: [KINDS.local] },
  { name: 'a pool spawned on a mesh and drawn as one', specs: [KINDS.mesh] },
  { name: 'a counted pool', specs: [KINDS.counted], took: ({ counted }) => counted },
  {
    name: 'every kind, two to an arena',
    specs: [busy(1), busy(2, { drag: 2 }), ...Object.values(KINDS)],
    limits: TWO_A_ARENA,
    took: ({ entries, depth, counted }, made) =>
      entries.includes('sortRange') && depth && counted && made.states().length >= 2,
  },
]

/** One image of `made` seen by `SEEN` on the fake device as it records: the entry points its pass
 *  set, whether it bound the scene's depth, whether it copied the counts out. */
function look({ gpu, particles, pools }: World) {
  for (const pool of pools) pool.advance(1 / 60)
  const passes = gpu.computePasses.length,
    copies = gpu.copies.length
  particles.run(pools, gpu.device.createCommandEncoder(), SEEN)
  const commands = gpu.computePasses.slice(passes).flatMap(({ commands }) => commands)
  return {
    entries: commands.flatMap(([name, [x]]) =>
      name === 'setPipeline' ? [(x as { entryPoint: string }).entryPoint] : [],
    ),
    depth: commands.some(([name, [at]]) => name === 'setBindGroup' && at === DEPTH_GROUP),
    counted: gpu.copies.slice(copies).some(({ from }) => from.label.endsWith(' counts')),
  }
}

/** `made`'s image of `SEEN`, its writes dropped and its commands encoded into nothing: what it
 *  allocates is the step's own. Returns its dispatches. */
function stubbed({ gpu, particles, pools }: World) {
  gpu.device.queue.writeBuffer = () => {}
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    end() {},
  }
  const encoder = {
    beginComputePass: () => pass,
    clearBuffer() {},
    copyBufferToBuffer() {},
  } as unknown as GPUCommandEncoder
  return () => {
    for (let at = 0; at < pools.length; at++) pools[at].advance(1 / 60)
    return particles.run(pools, encoder, SEEN)
  }
}

/** Pools of every kind and of other options — a curl noise and a wind, a time scale, a culling and
 *  a quality share, a lifetime's range —: what a world steps beside a pool. */
const COMPANY = [
  busy(11),
  busy(12, { drag: 2 }),
  busy(13, { capacity: 130 }),
  ...Object.values(KINDS),
  busy(14, { curlNoise: { strength: 3, frequency: 0.5, pan: [0.5, 0, 0.25] }, wind: {} }),
  busy(15, { timeScale: 0.75, cull: { distance: 400.5 }, qualityShare: { max: 0.75 } }),
  busy(16, { inheritVelocity: 0.5, lifetime: [0.25, 0.75] }),
]

/** The company's world, made, landed and stubbed at its first play, and its image. */
let company: (() => number) | undefined

/** Plays the company 300 images, the first time after making it: the price of a case's company is
 *  its images, its programs compiled once a file. */
async function playCompany() {
  if (!company) {
    const made = world(COMPANY, false)
    for (const pool of made.pools) pool.counted = pool.seed === COUNTED
    for (let i = 0; i < 8; i++, await tick()) made.frame()
    company = stubbed(made)
  }
  for (let image = 0; image < 300; image++) company()
}

for (const { name, specs, limits, took } of CASES)
  test(`an image that steps its pools and changes nothing allocates nothing: ${name}`, async () => {
    await playCompany()
    const made = world(specs, false, limits)
    for (const pool of made.pools) pool.counted = pool.seed === COUNTED
    for (let i = 0; i < 8; i++, await tick()) made.frame()
    for (let image = 0; image < 4; image++) made.frame()
    const seen = look(made)
    assert.ok(seen.entries.includes('main'), 'the pools step')
    if (took) assert.ok(took(seen, made), 'the image takes the kind’s branch')
    const image = stubbed(made)
    assert.ok(image() > 0, 'the pools step')
    const least = leastHeapGrowth(image)
    assert.ok(least < 50_000, `${least} bytes over ten thousand images`)
  })
