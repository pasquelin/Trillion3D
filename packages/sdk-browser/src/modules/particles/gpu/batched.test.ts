// Pools batched (#1286): every pool of an arena and a set of modules steps in one dispatch, as
// Niagara's GPU dispatch steps the instances of one emitter script together. Proven on the fake
// device, its kernels replayed through the shipped programs (`fakeParticleStep.ts`): pools stepped
// together end as each stepped alone, bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { slotsOf } from './arenas.ts'
import { BATCHED, instancesOf, placeOf, world } from '../batched/batchedWorld.fixture.ts'

test('pools stepped together in one dispatch a set end as each stepped alone, bit for bit', async () => {
  const together = world(BATCHED)
  const alone = BATCHED.map((spec) => world([spec]))
  const all = [together, ...alone]
  // The programs land, every pool moving from the first image — so placed in their order —, then
  // images: bursts now and then, warm-ups taken, some pools dying out.
  for (let i = 0; i < 4; i++, await tick()) for (const made of all) made.frame(i ? 0 : 40)
  for (let image = 0; image < 30; image++)
    for (const made of all) made.frame(image % 7 === 0 ? 40 : 0)
  const bytes = together.state()
  let base = 0
  BATCHED.forEach((_, member) => {
    const { capacity } = together.pools[member]
    const got = placeOf(bytes, capacity, member, base),
      want = placeOf(alone[member].state(), alone[member].pools[0].capacity, 0, 0)
    assert.deepEqual(got.window, want.window, `pool ${member}'s window`)
    assert.ok(instancesOf(got.window) > 0 || member === 3, `pool ${member} lives`)
    assert.deepEqual(got.slots, want.slots, `pool ${member}'s slots`)
    base += slotsOf(capacity)
  })
})

test('the pools of one set step in four dispatches a round, whatever their number, each drawn', async () => {
  for (const count of [16, 128, 512]) {
    const { gpu, frame } = world(
      Array.from({ length: count }, (_, i) => ({ capacity: 64, rate: 60, lifetime: 0.5, seed: i })),
      false,
    )
    for (let i = 0; i < 4; i++, await tick()) frame()
    const passes = gpu.computePasses.length
    const draws = frame()
    const dispatched = gpu.computePasses
      .slice(passes)
      .flatMap(({ commands }) => commands.filter(([name]) => name.startsWith('dispatch')))
    // Plan, windows, births, bound: one arena, one set of modules.
    assert.equal(dispatched.length, 4, `${count} pools`)
    assert.equal(draws, count, `${count} pools, a draw each`)
  }
})
