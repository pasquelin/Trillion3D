// Pools reshaped in their arenas (#1286, `arenas.ts`, `poolReshape.ts`): a pool grown past its room
// takes another of its arena — or of another arena where its own cannot grow so far —, its newest
// live particles carried there, every pool beside it stepped as it would be alone, bit for bit;
// two pools reshaped in one image, one taking the room the other left, keep theirs; a pool given
// back leaves its member and its room to the next, which finds them cleared, where a room no pool
// held is left as its buffer was made; a pool moved to another arena is drawn from the arena it
// moved to; and a member given back is taken again lowest first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import type { ParticlePool } from '../../../../sdk-core/src/fluids/particles.ts'
import { ARENA_HEAD_BYTES } from './stateWgsl.ts'
import { createArena, giveMember, PARTICLE_BYTES, slotAt, takeMember } from './arena.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { PARTICLE_DRAW_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { busy, instancesOf, placedOf, placeOf, world, type World } from './batchedWorld.fixture.ts'

/** Where the last image's words step `pool`: its member and the first of its slots. */
const placed = ({ gpu }: World, pool: ParticlePool) => placedOf(gpu, pool.seed)

/** `pool`'s window and slots in `bytes` where the last image stepped it in `made`. */
const bytesOf = (made: World, bytes: Uint8Array, pool: ParticlePool) => {
  const { member, base } = placed(made, pool)
  return placeOf(bytes, pool.capacity, member, base)
}

/** Each draw of `made`'s last image: the state its group binds (binding 1) and the buffer its
 *  arguments are read from — its arena's state, for a pool drawn from its window. */
function drawnStates({ gpu }: World) {
  const { commands } = gpu.passes.filter(({ label }) => label === PARTICLE_DRAW_PASS).at(-1)!
  let group: GPUBindGroupDescriptor | undefined
  const states: unknown[][] = []
  for (const [name, args] of commands) {
    if (name === 'setBindGroup' && args[0] === 0) group = args[1] as GPUBindGroupDescriptor
    if (name !== 'drawIndirect') continue
    const bound = [...group!.entries][1].resource as GPUBufferBinding
    states.push([bound.buffer, args[0]])
  }
  return states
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
  assert.ok(instancesOf(got.window) > 0, `${what} lives`)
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
  assert.deepEqual(
    together.gpu.clears.filter(({ buffer }) => buffer.label?.endsWith(' arena state')),
    [],
    'rooms no pool held: left as made, no clear',
  )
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
  const born = instancesOf(window)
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
  const drawn = drawnStates(together)
  assert.equal(drawn.length, 2, 'both drawn')
  for (const [bound, read] of drawn) assert.equal(bound, read, 'its group binds the state it draws')
})

test('members given back are taken again lowest first, whatever order they came back in', () => {
  const arena = createArena(fakeDevice().device, 64, 1024)
  const taken = [0, 1, 2, 3, 4].map(() => takeMember(arena))
  assert.deepEqual(taken, [0, 1, 2, 3, 4])
  for (const member of [3, 1, 4, 0]) giveMember(arena, member)
  assert.deepEqual(
    [0, 1, 2, 3, 4].map(() => takeMember(arena)),
    [0, 1, 3, 4, 5],
    'the given back lowest first, then a new one',
  )
})
