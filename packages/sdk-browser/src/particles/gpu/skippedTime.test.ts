// Time asked ahead past what anything lives is skipped (`poolStep.ts`): the skip leaves every
// particle of before it in its slot, alive by its age, and the ring's next births where the skipped
// ones would have ended. A window that wraps over those slots again must find them dead, as
// stepping through that time leaves them. Proven on the fake device, its kernels replayed through
// the shipped programs (`fakeParticleStep.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { PARTICLE_FLOATS } from '../../../../sdk-core/src/fluids/particles.ts'
import { placeOf, world } from './batchedWorld.fixture.ts'
import { PARTICLE_BYTES } from './arena.ts'

/** Slot `slot`'s particle among a pool's slots' bytes `slots`: its bytes, and whether it lives —
 *  its age (word 3) below its lifetime (word 7). */
function particle(slots: readonly number[], slot: number) {
  const bytes = slots.slice(slot * PARTICLE_BYTES, (slot + 1) * PARTICLE_BYTES)
  const floats = new Float32Array(Uint8Array.from(bytes).buffer, 0, PARTICLE_FLOATS)
  return { bytes, alive: floats[3] < floats[7] }
}

test('a pool whose time ahead was skipped ends as one stepped through it: none of before alive', async () => {
  const spec = { capacity: 8, lifetime: 1, seed: 9 }
  const skipped = world([spec]),
    stepped = world([spec])
  const both = [skipped, stepped]
  // Six born, slots 0 to 5, the programs landed.
  for (let i = 0; i < 4; i++, await tick()) for (const made of both) made.frame(i ? 0 : 6)
  const born = placeOf(skipped.state(), skipped.pools[0], 0, 0).slots
  for (let slot = 0; slot < 6; slot++) assert.ok(particle(born, slot).alive, `slot ${slot} born`)
  // Thirty seconds: skipped at once, or stepped a second an image, too short to skip.
  skipped.emitters[0].advance(30)
  skipped.frame()
  for (let image = 0; image < 30; image++) {
    stepped.emitters[0].advance(1)
    stepped.frame()
  }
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
  const [got, want] = both.map((made) => placeOf(made.state(), made.pools[0], 0, 0))
  assert.deepEqual(got.window, want.window, 'the window')
  const live = []
  for (let slot = 0; slot < spec.capacity; slot++) {
    const a = particle(got.slots, slot),
      b = particle(want.slots, slot)
    assert.equal(a.alive, b.alive, `slot ${slot} alive in both or in neither`)
    if (!b.alive) continue
    live.push(slot)
    assert.deepEqual(a.bytes, b.bytes, `slot ${slot}, bit for bit`)
  }
  assert.deepEqual(live, [0, 1, 6, 7], 'the four born alone')
})
