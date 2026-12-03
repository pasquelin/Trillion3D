// Time asked ahead past what anything lives is skipped (`poolStep.ts`): the skip leaves every
// particle of before it in its slot, alive by its age, and the ring's next births where the skipped
// ones would have ended. A window that wraps over those slots again must find them dead, as
// stepping through that time leaves them — a pool skipped alone; one reshaped in the image it
// skips, its particles carried into its new room and then cleared (`arenas.ts`, `prepare`), beside
// another pool of its arena that steps as alone; two pools of one arena skipping different times.
// Proven on the fake device, its kernels replayed through the shipped programs
// (`fakeParticleStep.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import type { ParticleEmitterSpec } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { PARTICLE_FLOATS } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { busy, placeOf, poolBytes, world, type World } from '../batched/batchedWorld.fixture.ts'
import { PARTICLE_BYTES } from './arena.ts'

/** Slot `slot`'s particle among a pool's slots' bytes `slots`: its bytes, and whether it lives —
 *  its age (word 3) below its lifetime (word 7). */
function particle(slots: readonly number[], slot: number) {
  const bytes = slots.slice(slot * PARTICLE_BYTES, (slot + 1) * PARTICLE_BYTES)
  const floats = new Float32Array(Uint8Array.from(bytes).buffer, 0, PARTICLE_FLOATS)
  return { bytes, alive: floats[3] < floats[7] }
}

type Bytes = ReturnType<typeof placeOf>

/** Asserts that `got` and `want`, a pool's bytes (`placeOf`) of `capacity` slots, hold one window
 *  and the same live slots, bit for bit, every other slot dead in both. Returns the live slots. */
function sameLife(got: Bytes, want: Bytes, capacity: number, what: string) {
  assert.deepEqual(got.window, want.window, `${what}: the window`)
  const live = []
  for (let slot = 0; slot < capacity; slot++) {
    const a = particle(got.slots, slot),
      b = particle(want.slots, slot)
    assert.equal(a.alive, b.alive, `${what}: slot ${slot} alive in both or in neither`)
    if (!b.alive) continue
    live.push(slot)
    assert.deepEqual(a.bytes, b.bytes, `${what}: slot ${slot}, bit for bit`)
  }
  return live
}

/** Lands the programs of `worlds`, `born` born in each pool of no rate. */
async function bear(worlds: readonly World[], born: number) {
  for (let i = 0; i < 4; i++, await tick()) for (const made of worlds) made.frame(i ? 0 : born)
}

/** Steps `made`'s first pool through thirty seconds a second an image: too short to skip. */
function stepThrough(made: World) {
  for (let image = 0; image < 30; image++) {
    made.emitters[0].advance(1)
    made.frame()
  }
}

/** The slots `from` to `to` − 1. */
const slotsFrom = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, k) => from + k)

const SMALL: ParticleEmitterSpec = { capacity: 8, lifetime: 1, seed: 9 }

test('a pool whose time ahead was skipped ends as one stepped through it: none of before alive', async () => {
  const skipped = world([SMALL]),
    stepped = world([SMALL])
  const both = [skipped, stepped]
  // Six born, slots 0 to 5, the programs landed.
  await bear(both, 6)
  const born = placeOf(skipped.state(), SMALL.capacity, 0, 0).slots
  for (let slot = 0; slot < 6; slot++) assert.ok(particle(born, slot).alive, `slot ${slot} born`)
  // Thirty seconds: skipped at once, or stepped a second an image, too short to skip.
  skipped.emitters[0].advance(30)
  skipped.frame()
  stepThrough(stepped)
  assert.deepEqual(
    both.map(({ pools: [pool] }) => [pool.emitted, pool.liveFor <= 0]),
    [
      [6, true],
      [6, true],
    ],
  )
  // Four born from slot 6, wrapping to 0 and 1: their window spans slots 0 to 7. Then an image's
  // step over it.
  for (const made of both) made.frame(4)
  for (const made of both) made.frame()
  const [got, want] = both.map((made) => placeOf(made.state(), SMALL.capacity, 0, 0))
  assert.deepEqual(sameLife(got, want, SMALL.capacity, 'the pool'), [0, 1, 6, 7])
})

test('a pool reshaped in the image its time ahead is skipped ends as one made at its new capacity and stepped through it', async () => {
  const skipped = world([SMALL]),
    stepped = world([{ ...SMALL, capacity: 16 }])
  const both = [skipped, stepped]
  await bear(both, 6)
  // Grown to 16 and thirty seconds ahead in one image: its six carried into its new ring at their
  // birth numbers' slots, 0 to 5, then cleared, the carries in before the clear.
  skipped.emitters[0].update({ capacity: 16 })
  skipped.emitters[0].advance(30)
  skipped.frame()
  stepThrough(stepped)
  // Twelve born from slot 6, wrapping to 0 and 1: their window spans the ring, slots 2 to 5 among
  // it.
  for (const made of both) made.frame(12)
  for (const made of both) made.frame()
  const [got, want] = both.map((made) => poolBytes(made, made.pools[0]))
  assert.deepEqual(sameLife(got, want, 16, 'the reshaped pool'), [0, 1, ...slotsFrom(6, 16)])
})

test('a pool grown past its room and skipped in one image beside another: it ends as stepped through, the other as alone', async () => {
  const beside = busy(7101)
  const skipped = world([SMALL, beside]),
    stepped = world([{ ...SMALL, capacity: 100 }]),
    alone = world([beside])
  const all = [skipped, stepped, alone]
  await bear(all, 6)
  // Grown to 100, past its room — the other pool's lies after it —: a room after the other's, its
  // six carried there, then cleared; and thirty seconds ahead, in one image.
  skipped.emitters[0].update({ capacity: 100 })
  skipped.emitters[0].advance(30)
  for (const made of [skipped, alone]) made.frame()
  stepThrough(stepped)
  // Ninety-seven born from slot 6, wrapping to 0, 1 and 2: their window spans the ring, slots 3 to
  // 5 among it.
  for (const made of all) made.frame(97)
  for (const made of all) made.frame()
  const [pool, other] = skipped.pools
  const got = poolBytes(skipped, pool),
    want = poolBytes(stepped, stepped.pools[0])
  assert.deepEqual(sameLife(got, want, 100, 'the grown pool'), [0, 1, 2, ...slotsFrom(6, 100)])
  assert.deepEqual(poolBytes(skipped, other), poolBytes(alone, alone.pools[0]), 'the other pool')
})

test('two pools of one arena skipping different times in one image each end as skipped alone', async () => {
  const specs = [SMALL, { capacity: 8, lifetime: 0.5, seed: 10 }]
  const together = world(specs),
    alone = specs.map((spec) => world([spec]))
  const all = [together, ...alone]
  await bear(all, 6)
  // Thirty seconds ahead for the first, ten for the second, in one image: both skipped.
  together.emitters[0].advance(30)
  alone[0].emitters[0].advance(30)
  together.emitters[1].advance(10)
  alone[1].emitters[0].advance(10)
  for (const made of all) made.frame()
  for (const made of all) made.frame(4)
  for (const made of all) made.frame()
  specs.forEach((spec, at) => {
    const got = poolBytes(together, together.pools[at]),
      want = poolBytes(alone[at], alone[at].pools[0])
    assert.deepEqual(got, want, `pool ${at}, bit for bit`)
    assert.deepEqual(sameLife(got, want, spec.capacity, `pool ${at}`), [0, 1, 6, 7])
  })
})
