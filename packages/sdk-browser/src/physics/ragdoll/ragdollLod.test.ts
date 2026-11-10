import test from 'node:test'
import assert from 'node:assert/strict'
import { gap, ragdollWorld } from './ragdoll.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'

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

test('a limp ragdoll let go of and taken back lies on where it rested, its fall told once', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.fall()
  world.run(600)
  assert.ok(ragdoll.settled, `it came to rest (${told})`)
  const lying = ragdoll.parts.map(({ position }) => [...position.elements])
  const fell = [...told]
  world.view.reach = 3
  world.run(30)
  assert.ok(ragdoll.demoted, 'beyond the simulation range, let go of: asleep where it lies')
  world.view.reach = 1000
  world.run(240)
  assert.ok(!ragdoll.demoted, 'taken back')
  assert.deepEqual(told, fell, 'its fall is not told again')
  const moved = Math.max(
    ...ragdoll.parts.map(({ position }, k) => gap(position.elements, lying[k])),
  )
  assert.ok(moved < 2e-3, `it lies where it rested (${moved.toFixed(4)} m)`)
})
