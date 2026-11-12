// An image whose step gives no pool another capacity or place allocates nothing (#1286):
// whatever its pools — plain ones, one with a drag, one past a block of slots, a sorted one, a
// colliding one with the scene's depth, a local-space one, one spawned on a mesh, a counted one,
// one skipping time ahead or switching its space at every image, the lists they fill written in
// place — and however many arenas hold them (`allocation.fixture.ts`; the draws,
// `drawAllocation.test.ts`). Each case first plays a company of pools of every kind and option; a
// whole image on the fake device shows its own kind take its branch, before its images are
// measured — their writes and commands dropped — and after.
import test from 'node:test'
import assert from 'node:assert/strict'
import { leastHeapGrowth } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { ParticleEmitterSpec } from '../../../../sdk-core/src/fluids/emitter.ts'
import type { PoolShape } from '../../../../sdk-core/src/fluids/poolShape.ts'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/options.ts'
import { ARENA_HEAD_BYTES, NO_TALLY } from './stateWgsl.ts'
import { PARTICLE_BYTES, slotAt } from './arena.ts'
import { DEPTH_GROUP } from './collisionWgsl.ts'
import { SIGHT, STEP } from './stepLayout.ts'
import { SORT_STEP } from './depthSortWgsl.ts'
import { busy, entryOf, lastEntries, world, type World } from './batchedWorld.fixture.ts'
import { COUNTED, KINDS, landed, playCompany, SEEN, stubbed } from './allocation.fixture.ts'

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

/** Whether a slot of the last image's words holds a sight (`SIGHT`) whose clip matrix's last
 *  column is `viewProj · (1.5, 2.25, −3, 1)`: the view moved to the colliding pool's anchor. */
function sighted(gpu: World['gpu']) {
  const words = lastEntries(gpu),
    floats = new Float32Array(words.buffer, words.byteOffset, words.length),
    want = [1.5, 2.25, Math.fround(0.1), 3].join()
  for (let slot = 0; slot + STEP.words <= floats.length; slot += STEP.words)
    for (let sight = slot; sight + SIGHT.words <= slot + STEP.words; sight += SIGHT.words) {
      const at = sight + SIGHT.at.clip + 12
      if ([...floats.subarray(at, at + 4)].join() === want) return true
    }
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
 *  every image (`each`), and what proves a whole image of it takes its branch. */
const CASES: {
  name: string
  specs: ParticleEmitterSpec[]
  limits?: Record<string, number>
  each?: (made: World) => void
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
  { name: 'a pool spawned on a mesh', specs: [KINDS.mesh], took: SHAPES },
  { name: 'a counted pool', specs: [KINDS.counted], took: COUNTS },
  {
    name: 'a pool skipping time ahead at every image',
    specs: [busy(12)],
    each: (made) => made.emitters[0].advance(30),
    // Its room cleared after the carries in (`arenas.ts`, `prepare`).
    took: ({ cleared }) => cleared,
  },
  {
    name: 'a pool switching its space at every image',
    specs: [busy(13)],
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

for (const { name, specs, limits, each, took } of CASES)
  test(`an image whose step gives no pool another capacity or place allocates nothing: ${name}`, async () => {
    await playCompany()
    const made = world(specs, false, limits)
    await landed(made)
    const seen = look(made, each)
    assert.ok(seen.entries.includes('main'), 'the pools step')
    assert.ok(took(seen, made), 'the image takes the kind’s branch')
    const image = stubbed(made, each)
    assert.ok(image.step() > 0, 'the pools step')
    const least = leastHeapGrowth(image.step)
    assert.ok(least < 50_000, `${least} bytes over ten thousand images`)
    // The measured images took the branch too: one more, whole.
    image.restore()
    assert.ok(took(look(made, each), made), 'after the measured images, the branch still taken')
  })
