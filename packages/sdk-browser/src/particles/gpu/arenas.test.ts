// Pools reshaped in their arenas (#1286, `arenas.ts`, `poolReshape.ts`): a pool grown past its room
// takes another of its arena — or of another arena where its own cannot grow so far —, its newest
// live particles carried there, every pool beside it stepped as it would be alone, bit for bit;
// two pools reshaped in one image, one taking the room the other left, keep theirs; and a pool given
// back leaves its member and its room to the next, which finds them cleared.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { writtenBytes } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import type { ParticleEmitterSpec } from '../../../../sdk-core/src/fluids/emitter.ts'
import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { STEP } from './stepLayout.ts'
import { ARENA_HEAD_BYTES } from './stateWgsl.ts'
import { PARTICLE_BYTES, slotAt } from './arena.ts'
import { placeOf, world } from './batchedWorld.fixture.ts'

type World = ReturnType<typeof world>

/** A pool of 64 that fills and wraps its ring within a few images, seeded `seed`. */
const busy = (seed: number, more: Partial<ParticleEmitterSpec> = {}): ParticleEmitterSpec => ({
  ...{ capacity: 64, rate: 600, lifetime: 0.5, seed },
  ...more,
})

/** Where the last image's words step `pool`: its member and the first of its slots, read from the
 *  entry its seed and capacity name. */
function placed({ gpu }: World, pool: ParticlePool) {
  const write = gpu.writes.filter(({ buffer }) => buffer.label.endsWith(' steps')).at(-1)!
  const uints = new Uint32Array(writtenBytes(write).slice().buffer)
  for (let at = 0; at + STEP.words <= uints.length; at += STEP.words)
    if (uints[at + STEP.at.seed] === pool.seed && uints[at + STEP.at.capacity] === pool.capacity)
      return { member: uints[at + STEP.at.member], base: uints[at + STEP.at.base] }
  return assert.fail(`pool ${pool.seed} not stepped`)
}

/** `pool`'s window and slots in `bytes` where the last image stepped it in `made`. */
const bytesOf = (made: World, bytes: Uint8Array, pool: ParticlePool) => {
  const { member, base } = placed(made, pool)
  return placeOf(bytes, pool, member, base)
}

/** Lands the programs of `worlds` and steps `images` images in each. */
async function settle(worlds: readonly World[], images: number) {
  for (let i = 0; i < 4; i++, await tick()) for (const made of worlds) made.frame()
  for (let image = 0; image < images; image++) for (const made of worlds) made.frame()
}

/** Asserts that `pool` of `made` holds what the one pool of `alone` holds, bit for bit. */
function same(made: World, bytes: Uint8Array, pool: ParticlePool, alone: World, what: string) {
  const got = bytesOf(made, bytes, pool),
    want = bytesOf(alone, alone.state(), alone.pools[0])
  assert.deepEqual(got.window, want.window, `${what}'s window`)
  assert.ok(got.window[4] > 0 || got.window[1] > 0, `${what} lives`)
  assert.deepEqual(got.slots, want.slots, `${what}'s slots`)
}

test('a pool grown past its room takes another of its arena; the pool beside it steps as alone', async () => {
  const specs = [busy(7001), busy(7002)]
  const together = world(specs),
    alone = specs.map((spec) => world([spec]))
  await settle([together, ...alone], 12)
  for (const made of [together, alone[0]]) made.emitters[0].update({ capacity: 100 })
  for (let image = 0; image < 10; image++) for (const made of [together, ...alone]) made.frame()
  assert.deepEqual(placed(together, together.pools[0]), { member: 0, base: 128 })
  assert.deepEqual(placed(alone[0], alone[0].pools[0]), { member: 0, base: 0 }, 'grown in place')
  const bytes = together.state()
  same(together, bytes, together.pools[0], alone[0], 'the grown pool')
  same(together, bytes, together.pools[1], alone[1], 'the pool beside it')
})

test('two pools reshaped in one image keep their particles, one taking the room the other left', async () => {
  const specs = [busy(7011), busy(7012), busy(7013)]
  const together = world(specs),
    alone = specs.map((spec) => world([spec]))
  const [first, second, third] = together.pools
  await settle([together, ...alone], 12)
  for (const at of [0, 1]) {
    together.emitters[at].update({ capacity: 100 })
    alone[at].emitters[0].update({ capacity: 100 })
  }
  // The second first, its room given back between the first's and the third's: the first then
  // takes the room both left, the second's among it.
  together.frame(0, [second, first, third])
  for (const made of alone) made.frame()
  for (let image = 0; image < 6; image++) for (const made of [together, ...alone]) made.frame()
  assert.deepEqual(placed(together, first), { member: 0, base: 0 })
  assert.deepEqual(placed(together, second), { member: 1, base: 192 })
  assert.deepEqual(placed(together, third), { member: 2, base: 128 })
  const bytes = together.state()
  for (const [at, what] of [
    [0, 'the first'],
    [1, 'the second'],
    [2, 'the third'],
  ] as const)
    same(together, bytes, together.pools[at], alone[at], what)
})

test('a pool given back in the middle of an arena leaves its member and room to the next, cleared', async () => {
  const specs = [busy(7021), busy(7022), busy(7023), busy(7024, { capacity: 50 })]
  const together = world(specs)
  const [first, gone, third, next] = together.pools
  for (let i = 0; i < 4; i++, await tick()) together.frame(0, [first, gone, third])
  for (let image = 0; image < 12; image++) together.frame(0, [first, gone, third])
  assert.deepEqual(placed(together, gone), { member: 1, base: 64 })
  together.frame(0, [first, third])
  const clears = together.gpu.clears.length
  together.frame(0, [first, third, next])
  assert.deepEqual(placed(together, next), { member: 1, base: 64 }, 'its member and room')
  assert.ok(
    together.gpu.clears
      .slice(clears)
      .some(({ offset, size }) => offset === slotAt(64) && size === 64 * PARTICLE_BYTES),
    'its room cleared before its first step',
  )
  // Its first image wrote its births alone, from its first slot: every slot past them is dead, as
  // in a buffer of its own, none of the pool given back.
  const { window, slots } = bytesOf(together, together.state(), next)
  const born = new Uint32Array(Uint8Array.from(window).buffer)[1]
  assert.ok(born > 0 && born < next.capacity, `${born} born`)
  assert.ok(slots.slice(born * PARTICLE_BYTES).every((byte) => byte === 0))
})

test('a pool grown past what its arena binds moves to another, its modules written there', async () => {
  const limits = { maxStorageBufferBindingSize: ARENA_HEAD_BYTES + 128 * PARTICLE_BYTES }
  const specs = [busy(7031, { speedOverLife: [{ at: 1, value: 0 }], drag: 1 }), busy(7032)]
  const together = world(specs, true, limits),
    alone = specs.map((spec) => world([spec], true, limits))
  await settle([together, ...alone], 12)
  for (const made of [together, alone[0]]) made.emitters[0].update({ capacity: 100 })
  for (let image = 0; image < 10; image++) for (const made of [together, ...alone]) made.frame()
  const [held, moved] = together.states()
  assert.equal(together.states().length, 2, 'its arena kept by the other pool, one more made')
  assert.deepEqual(placed(together, together.pools[0]), { member: 0, base: 0 })
  same(together, moved, together.pools[0], alone[0], 'the moved pool')
  same(together, held, together.pools[1], alone[1], 'the pool left')
})
