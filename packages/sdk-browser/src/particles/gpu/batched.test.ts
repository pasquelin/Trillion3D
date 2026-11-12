// Pools batched (#1286): every pool of an arena and a set of modules steps in one dispatch, as
// Niagara's GPU dispatch steps the instances of one emitter script together. Proven on the fake
// device, its kernels replayed through the shipped programs (`fakeParticleStep.ts`): pools stepped
// together end as each stepped alone, bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import type { ParticleEmitterSpec } from '../../../../sdk-core/src/fluids/emitter.ts'
import { slotsOf } from './arenas.ts'
import { placeOf, world } from './batchedWorld.fixture.ts'

/** Emitters of several sets of modules, rates, bursts, a warm-up of many steps and a mesh shape. */
const SPECS: ParticleEmitterSpec[] = [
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

test('pools stepped together in one dispatch a set end as each stepped alone, bit for bit', async () => {
  const together = world(SPECS)
  const alone = SPECS.map((spec) => world([spec]))
  const all = [together, ...alone]
  // The programs land, every pool moving from the first image — so placed in their order —, then
  // images: bursts now and then, warm-ups taken, some pools dying out.
  for (let i = 0; i < 4; i++, await tick()) for (const made of all) made.frame(i ? 0 : 40)
  for (let image = 0; image < 30; image++)
    for (const made of all) made.frame(image % 7 === 0 ? 40 : 0)
  const bytes = together.state()
  let base = 0
  SPECS.forEach((_, member) => {
    const pool = together.pools[member]
    const got = placeOf(bytes, pool, member, base),
      want = placeOf(alone[member].state(), alone[member].pools[0], 0, 0)
    assert.deepEqual(got.window, want.window, `pool ${member}'s window`)
    assert.ok(got.window[4] > 0 || got.window[1] > 0 || member === 3, `pool ${member} lives`)
    assert.deepEqual(got.slots, want.slots, `pool ${member}'s slots`)
    base += slotsOf(pool.capacity)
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
