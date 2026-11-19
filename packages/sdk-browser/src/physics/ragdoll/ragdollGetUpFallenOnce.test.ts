// Rising by its get-up's clip, set on its ground (`ragdollGetUp.ts`, `ragdollStates.ts`), a ragdoll
// is sent 'animated': it has neither fallen nor settled, and what its bodies tell of it is what
// lasts for its rig's life alone — its fall told once, as it lay. No module: its ticks are the
// page's, handed as the worker hands them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { lyingActive } from './ragdollGetUp.fixture.ts'
import type { Made } from './ragdollMade.ts'

test("rising by its clip, a tick its bodies wrote lying, before the module took its rise, tells no 'fallen' a second time (no module)", () => {
  const { page, ragdoll, told } = lyingActive()
  const falls = () => told.filter((event) => event === 'fallen').length
  assert.equal(falls(), 1, `lying at rest after its fall, its fall told (${told})`)
  page.frame()
  assert.equal(ragdoll.mode, 'animated', 'it rose')
  // A worker behind hands a tick it ran before the rise's commands came: it heard one fewer, its
  // bodies lying at rest where they lay.
  const [{ id }] = page.ragdolls.made() as readonly Made[]
  const lying = RAGDOLL_STATUS.fallen | RAGDOLL_STATUS.rested
  page.tick(id, ragdoll, lying, undefined, 0, page.s.wakes - 1)
  assert.equal(falls(), 1, `its fall told once (${told})`)
})
