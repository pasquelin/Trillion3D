// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets held still, reads its ground again
// for, at the module's own level, when what bears it is a body of the simulation — a crate heavier
// than it, which it stands on as on any ground —: asleep, nothing — no cast —; taken away, or
// pushed from under it, which wakes it, its ground read again: it comes down onto the ground. On
// the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { block, lowestOf, STEP } from './ragdollBehaviour.fixture.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'
import { groundedArm, HAND, runOn, underMiddle } from './ragdollGetUpGroundArm.fixture.ts'
import { castsOf, mm, SINK } from './ragdollGetUpGround.fixture.ts'

/** How far the crate set under the hand reaches up into it, m: 3 cm over its lowest point — past
 *  the slop a body at rest sinks into what it lies on —; how many times the arm's weight it weighs:
 *  what does not give way under it. */
const REACH = 0.03
const HEAVIER = 3

/** How long the crate and the arm are left still, s: the physics' half second at rest for the arm's
 *  kinematic parts to fall asleep, then as long again for the crate they touch — a body awake
 *  wakes a crate it touches —, and as long again. */
const STILL = 2

/** How fast the crate is pushed across the arm, m/s: out from under the hand, its friction on the
 *  ground stopping it some way past. */
const PUSHED = 2

/** The arm set on its ground (`groundedArm`), a dynamic crate `HEAVIER` times its weight then set
 *  down under the middle of its hand reaching `REACH` into it (`underMiddle`), all left still for
 *  `STILL` seconds: its world, its root's target height, the crate's mesh and mass, and its
 *  bodies as the last frame wrote them, risen onto the crate. */
async function onCrate() {
  const { world, ragdoll, pose, bodies } = await groundedArm()
  const mass = HEAVIER * massOf(ragdoll)
  const { size, at } = underMiddle(ragdoll, bodies, HAND, lowestOf(ragdoll, HAND) + REACH)
  const crate = block(world, size, at, mass)
  const risen = runOn(world, Math.round(STILL / STEP), bodies)!
  const by = risen[1] - pose[1]
  assert.ok(by > REACH / 2, `it rose onto the crate (${mm(by)} mm)`)
  return { world, root: pose[1], crate, mass, risen }
}

test('raised onto a crate heavier than it, its targets still, the crate asleep: it stands on it and reads its ground no more — no cast', async () => {
  const { world, root, risen } = await onCrate()
  const casts = castsOf(world)
  const before = casts()
  const still = runOn(world, 10, risen)!
  assert.equal(casts() - before, 0, 'on the crate asleep, its targets still: casts over 10 frames')
  assert.ok(still[1] - root > REACH / 2, 'it stands on the crate still')
})

test('raised onto a crate heavier than it, its targets still, the crate taken away — a body of the simulation, no static one —: it comes down onto the ground', async () => {
  const { world, root, crate, risen } = await onCrate()
  crate.removeFromParent()
  const down = runOn(world, 30, risen)!
  assert.ok(
    down[1] - root < SINK,
    `the crate taken away, its targets still, it stands ${mm(down[1] - root)} mm over its pose`,
  )
})

test('raised onto a crate heavier than it, its targets still, the crate pushed from under its hand — woken —: it comes down onto the ground', async () => {
  const { world, root, crate, mass, risen } = await onCrate()
  world.writer.impulse(crate.physics!._index, [0, 0, PUSHED * mass])
  const down = runOn(world, 60, risen)!
  assert.ok(
    down[1] - root < SINK,
    `the crate pushed from under its hand, its targets still, it stands ${mm(down[1] - root)} mm over its pose`,
  )
})
