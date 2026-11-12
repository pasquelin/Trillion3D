// An image that gives no pool another capacity or place allocates nothing (#1286): whatever its
// pools — plain ones, one with a drag, one past a block of slots, a sorted one, a colliding one
// with the scene's depth, a local-space one, one spawned on a mesh and drawn as one — its draw
// measured too —, a counted one, one skipping time ahead or switching its space at every image,
// the lists they fill written in place — and however many arenas hold them. The view is turned and
// moved off the axes and the pools stand off the origin, so the numbers an image hands on are
// fractions. Each case first plays a company of pools of every kind
// and of other options, so every site an image runs has seen them all whatever ran before; a whole
// image on the fake device shows its own kind take its branch, before its images are measured —
// their writes and commands dropped — and after.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { leastHeapGrowth } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { ParticleEmitterSpec } from '../../../../sdk-core/src/fluids/emitter.ts'
import type { PoolShape } from '../../../../sdk-core/src/fluids/poolShape.ts'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/options.ts'
import { ARENA_HEAD_BYTES, NO_TALLY } from './stateWgsl.ts'
import { PARTICLE_BYTES, slotAt } from './arena.ts'
import { DEPTH_GROUP } from './collisionWgsl.ts'
import { SIGHT, STEP } from './stepLayout.ts'
import { SORT_STEP } from './depthSortWgsl.ts'
import { DRAW } from '../drawWords.ts'
import type { SeenView } from './stepPlan.ts'
import { busy, entryOf, lastEntries, world, type World } from './batchedWorld.fixture.ts'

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

/** The seed of the pool the page counts. */
const COUNTED = 8
const TRIANGLE = [0, 0, 0, 1, 0.5, 0, 0, 1, 0.25]
/** A turn of a third of a round about (1, 1, 1): x to y, y to z, z to x — turned back, the east
 *  wind blows along z and gravity falls along −x, exactly. */
const THIRD = [0.5, 0.5, 0.5, 0.5]
const KINDS = {
  sorted: busy(4, { sort: 'viewDepth', origin: [0.5, 0.25, -2] }),
  colliding: busy(5, { collision: {}, origin: [1.5, 2.25, -3] }),
  local: busy(6, { space: 'local', origin: [1.25, 0.5, -0.75], orientation: THIRD }),
  mesh: busy(7, { shape: { kind: 'mesh', positions: TRIANGLE }, mesh: { positions: TRIANGLE } }),
  counted: busy(COUNTED, { origin: [-0.5, 1, 0.25] }),
}

/** Arenas of 128 slots: two pools of 64 to one. */
const TWO_A_ARENA = { maxStorageBufferBindingSize: ARENA_HEAD_BYTES + 128 * PARTICLE_BYTES }
/** The shapes a pool switching its space at every image takes in turn. */
const LOCAL: PoolShape = { capacity: 64, emitPerFrame: 64, space: 'local' },
  WORLD: PoolShape = { capacity: 64, emitPerFrame: 64, space: 'world' }

/** A whole image of a case on the fake device (`look`): the entry points its pass set, whether it
 *  bound the scene's depth, copied the counts out and cleared a room, and its device. */
type Look = ReturnType<typeof look>
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

/** The words of the last slot of the last image's steps — a sort's, where one sorts —, as floats
 *  and as unsigned integers. */
function lastSlot(gpu: World['gpu']) {
  const words = lastEntries(gpu),
    uints = words.subarray(words.length - STEP.words)
  return { uints, floats: new Float32Array(uints.buffer, uints.byteOffset, STEP.words) }
}

/** Whether the last image's words hold a sight (`SIGHT`) whose clip matrix's last column is
 *  `viewProj · (1.5, 2.25, −3, 1)`: the view moved to the colliding pool's anchor. */
function sighted(gpu: World['gpu']) {
  const floats = new Float32Array(lastEntries(gpu).buffer),
    want = [1.5, 2.25, Math.fround(0.1), 3].join()
  for (let at = SIGHT.at.clip + 12; at + 4 <= floats.length; at += SIGHT.words)
    if ([...floats.subarray(at, at + 4)].join() === want) return true
  return false
}

/** What proves each kind's branch in a whole image. The sort's words, the view's forward in them;
 *  the colliding step's depth bound and its sight; the local step's wind and gravity turned back
 *  into its frame and its turn none — a world pool's is its emitter's —; the mesh shape's rows
 *  among the tables, past its corners'; the counted step's word. */
const SORTS = ({ entries, gpu }: Look) => {
  const { uints, floats } = lastSlot(gpu),
    at = SORT_STEP.at.forward
  return (
    entries.includes('sortRange') &&
    uints[SORT_STEP.at.capacity] === 64 &&
    near(floats[at], -0.6) &&
    floats[at + 1] === 0 &&
    near(floats[at + 2], -0.8)
  )
}
const COLLIDES = ({ depth, gpu }: Look) => depth && sighted(gpu)
const TURNS = ({ gpu }: Look) => {
  const { floats } = entryOf(gpu, 6),
    { wind, acceleration, orientation } = STEP.at
  return (
    [...floats.subarray(wind, wind + 3)].join() === '0,0,1' &&
    floats[acceleration] === Math.fround(-GRAVITY_PRESETS.earth) &&
    floats[acceleration + 1] === 0 &&
    floats[acceleration + 2] === 0 &&
    [...floats.subarray(orientation, orientation + 4)].join() === '0,0,0,1'
  )
}
const SHAPES = ({ gpu }: Look) => entryOf(gpu, 7).uints[STEP.at.mesh] > 0
const COUNTS = ({ counted, gpu }: Look) =>
  counted && entryOf(gpu, COUNTED).uints[STEP.at.tally] !== NO_TALLY

/** Each case's pools, the device's limits where they are not the default, what its page does at
 *  every image (`each`), whether its draw is measured, and what proves a whole image of it takes
 *  its branch. */
const CASES: {
  name: string
  specs: ParticleEmitterSpec[]
  limits?: Record<string, number>
  each?: (made: World) => void
  draws?: boolean
  took: (seen: Look, made: World) => boolean
}[] = [
  {
    name: 'plain pools, one with a drag, one past a block of slots',
    specs: [busy(1), busy(2, { drag: 2 }), busy(3, { capacity: 130 })],
    // Two sets of modules — the drag's alone —, the third pool's room after the first two.
    took: ({ gpu }) =>
      [1, 2, 3].map((seed) => entryOf(gpu, seed).uints[STEP.at.setCount]).join() === '2,1,2' &&
      entryOf(gpu, 3).uints[STEP.at.base] === 128,
  },
  { name: 'a sorted pool', specs: [KINDS.sorted], took: SORTS },
  { name: 'a colliding pool', specs: [KINDS.colliding], took: COLLIDES },
  { name: 'a local-space pool', specs: [KINDS.local], took: TURNS },
  {
    name: 'a pool spawned on a mesh and drawn as one',
    specs: [KINDS.mesh],
    draws: true,
    took: SHAPES,
  },
  { name: 'a counted pool', specs: [KINDS.counted], took: COUNTS },
  {
    name: 'a pool skipping time ahead at every image',
    specs: [busy(9)],
    each: (made) => made.emitters[0].advance(30),
    // Its room cleared after the carries in (`arenas.ts`, `prepare`).
    took: ({ cleared }) => cleared,
  },
  {
    name: 'a pool switching its space at every image',
    specs: [busy(10)],
    each: ({ pools: [pool] }) => pool.reshape(pool.space === 'world' ? LOCAL : WORLD),
    took: ({ entries }) => entries[0] === 'reframe',
  },
  {
    name: 'every kind, two to an arena',
    specs: [busy(1), busy(2, { drag: 2 }), ...Object.values(KINDS)],
    limits: TWO_A_ARENA,
    took: (seen, made) =>
      SORTS(seen) &&
      COLLIDES(seen) &&
      TURNS(seen) &&
      SHAPES(seen) &&
      COUNTS(seen) &&
      made.states().length >= 2,
  },
]

/** One image of `made` seen by `SEEN` on the fake device as it records, its page's own move
 *  `each` first: the entry points its pass set, whether it bound the scene's depth, copied the
 *  counts out and cleared a pool's room, and the device. */
function look(made: World, each?: (made: World) => void) {
  const { gpu, particles, pools } = made
  for (const pool of pools) pool.advance(1 / 60)
  each?.(made)
  const passes = gpu.computePasses.length,
    copies = gpu.copies.length,
    clears = gpu.clears.length
  particles.run(pools, gpu.device.createCommandEncoder(), SEEN)
  const commands = gpu.computePasses.slice(passes).flatMap(({ commands }) => commands)
  return {
    gpu,
    entries: commands.flatMap(([name, [x]]) =>
      name === 'setPipeline' ? [(x as { entryPoint: string }).entryPoint] : [],
    ),
    depth: commands.some(([name, [at]]) => name === 'setBindGroup' && at === DEPTH_GROUP),
    counted: gpu.copies.slice(copies).some(({ from }) => from.label.endsWith(' counts')),
    cleared: gpu.clears
      .slice(clears)
      .some(({ offset, size }) => offset === slotAt(0) && size === 64 * PARTICLE_BYTES),
  }
}

/** `made`'s images of `SEEN` — its step (`step`) and its draw (`draw`) —, its writes dropped and
 *  its commands encoded into nothing: what they allocate is the particles' own; `restore` gives
 *  the device its writes back. */
function stubbed(made: World, each?: (made: World) => void) {
  const { gpu, particles, pools } = made,
    { queue } = gpu.device,
    write = queue.writeBuffer
  queue.writeBuffer = () => {}
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    setViewport() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    drawIndirect() {},
    end() {},
  }
  const encoder = {
    beginComputePass: () => pass,
    beginRenderPass: () => pass,
    clearBuffer() {},
    copyBufferToBuffer() {},
  } as unknown as GPUCommandEncoder
  const target = {} as GPUTextureView
  const view = { encoder, target, depth: target, size: [8, 8], ...SEEN, world: SEEN.world! }
  return {
    step: () => {
      for (let at = 0; at < pools.length; at++) pools[at].advance(1 / 60)
      each?.(made)
      return particles.run(pools, encoder, SEEN)
    },
    draw: () => particles.draw(pools, view),
    restore: () => void (queue.writeBuffer = write),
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

/** The company's world, made, landed and stubbed at its first play. */
let company: ReturnType<typeof stubbed> | undefined

/** Plays the company 300 images — steps and draws —, the first time after making it: the price of
 *  a case's company is its images, its programs compiled once a file. */
async function playCompany() {
  if (!company) {
    const made = world(COMPANY, false)
    for (const pool of made.pools) pool.counted = pool.seed === COUNTED
    for (let i = 0; i < 8; i++, await tick()) made.frame()
    company = stubbed(made)
  }
  for (let image = 0; image < 300; image++) (company.step(), company.draw())
}

/** The mesh pool's draw words as the last image wrote them on `gpu`: its frame's words — the ring's
 *  next birth, its capacity and its seed — are a mesh's alone. */
function meshDrawn(gpu: World['gpu']) {
  const write = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith(' draw')).at(-1)!,
    words = new Uint32Array(writtenBytes(write).slice().buffer)
  return words[DRAW.at.capacity] === 64 && words[DRAW.at.seed] === 7
}

for (const { name, specs, limits, each, draws, took } of CASES)
  test(`an image that gives no pool another capacity or place allocates nothing: ${name}`, async () => {
    await playCompany()
    const made = world(specs, false, limits)
    for (const pool of made.pools) pool.counted = pool.seed === COUNTED
    for (let i = 0; i < 8; i++, await tick()) made.frame()
    for (let image = 0; image < 4; image++) made.frame()
    const seen = look(made, each)
    assert.ok(seen.entries.includes('main'), 'the pools step')
    assert.ok(took(seen, made), 'the image takes the kind’s branch')
    if (draws) assert.ok(made.frame() === 1 && meshDrawn(made.gpu), 'its draw a mesh’s')
    const image = stubbed(made, each)
    assert.ok(image.step() > 0, 'the pools step')
    const least = leastHeapGrowth(image.step)
    assert.ok(least < 50_000, `${least} bytes over ten thousand images`)
    if (draws) {
      assert.equal(image.draw(), 1, 'the pool draws')
      const drawn = leastHeapGrowth(image.draw)
      assert.ok(drawn < 50_000, `${drawn} bytes over ten thousand draws`)
    }
    // The measured images took the branch too: one more, whole.
    image.restore()
    assert.ok(took(look(made, each), made), 'after the measured images, the branch still taken')
  })
