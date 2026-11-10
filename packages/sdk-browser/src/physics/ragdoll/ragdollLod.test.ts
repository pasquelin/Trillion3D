import test from 'node:test'
import assert from 'node:assert/strict'
import { gap, ragdollWorld } from './ragdoll.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

test('past its budget, the level of detail lets the farthest ragdoll go, and takes it back', async () => {
  const world = await ragdollWorld({ ragdolls: 1 })
  const near = world.place(0, 0).ragdoll,
    far = world.place(0, -30).ragdoll
  near.mode = far.mode = 'active'
  world.run(30)
  assert.deepEqual([near.demoted, far.demoted], [false, true], 'one simulated: the nearer')
  // Let go, an active ragdoll is moved by the animation: kinematic, still, it sleeps.
  world.view.eye = [0, 1.5, -36]
  world.run(30)
  assert.deepEqual([near.demoted, far.demoted], [true, false], 'the eye moved: the other')
  const awake = world.jolt.active()
  assert.ok(awake <= far.parts.length, `one ragdoll's bodies awake at most (${awake})`)
  near.fall()
  far.fall()
  world.run(5)
  assert.ok(near.demoted && !far.demoted, 'a limp one past the budget is let go too')
  world.view.reach = 3
  world.run(5)
  assert.ok(near.demoted && far.demoted, 'beyond the simulation range, every one is let go')
})

type World = Awaited<ReturnType<typeof ragdollWorld>>

/** How far a limp ragdoll at rest after its fall moves once `wake` woke it, and what it told
 *  again meanwhile. */
async function woken(wake: (world: World, ragdoll: Ragdoll) => void) {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.fall()
  world.run(600)
  assert.ok(ragdoll.settled, `it came to rest (${told})`)
  const lying = ragdoll.parts.map(({ position }) => [...position.elements])
  const fell = told.length
  wake(world, ragdoll)
  world.run(240)
  const moved = ragdoll.parts.map(({ position }, k) => gap(position.elements, lying[k]))
  return { moved: maxOf(moved), again: told.slice(fell) }
}

test('a limp ragdoll let go of and taken back lies on where it rested, its fall told once', async () => {
  // Any drive asked anew wakes a body at rest, which settles by a hair: its strength.
  const nudged = await woken((world, ragdoll) => {
    ragdoll.strength = 1.5
    world.run(30)
    ragdoll.strength = 1
  })
  const taken = await woken((world, ragdoll) => {
    world.view.reach = 3
    world.run(30)
    assert.ok(ragdoll.demoted, 'beyond the simulation range, let go of: asleep where it lies')
    world.view.reach = 1000
  })
  assert.deepEqual([...taken.again, ...nudged.again], [], 'its fall is not told again')
  const [moved, settles] = [taken.moved, nudged.moved]
  assert.ok(moved < settles + 1e-3, `it lies where it rested (${moved} m; woken, ${settles} m)`)
})

test('at rest, its relaxed muscles hold a ragdoll where it lies: woken, it moves as one with none', async () => {
  // The same drive asked again wakes it; with no muscle, it settles by a hair alone.
  const held = await woken((_, ragdoll) => void (ragdoll.strength = 1))
  const slack = await woken((_, ragdoll) => void (ragdoll.strength = 0))
  assert.ok(
    held.moved < slack.moved + 1e-3,
    `its muscles drag it nowhere (${held.moved} m; slack, ${slack.moved} m)`,
  )
})
