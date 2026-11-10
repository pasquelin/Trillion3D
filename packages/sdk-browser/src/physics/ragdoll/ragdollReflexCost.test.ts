import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { foldPoses, NO_REFLEXES, shove } from './ragdollReflexes.fixture.ts'

/** The FNV-1a seed. */
const SEED = 2166136261
/** What the scene below drew, frame by frame — two active ragdolls, one held at half, both hit,
 *  the second let go limp —, every reflex at 0: their controller never runs (`jolt_reflex_visits`),
 *  the drive is the plain active ragdoll's. Equal on Jolt v5.6.0 to develop's module before the
 *  reflexes (d9ad1546c9, e16e71b3); recorded again on Jolt 6a985659, whose contacts' friction
 *  moved every step. */
const PLAIN_ACTIVE = 'ea1c6066'

test('every reflex at 0 drives a ragdoll bit for bit as the plain active ragdoll did', async () => {
  const world = await ragdollWorld()
  const a = world.place(0, 0).ragdoll,
    b = world.place(2, 0).ragdoll
  a.reflexes = NO_REFLEXES
  b.reflexes = NO_REFLEXES
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number,
    before = visits()
  world.run(2)
  a.mode = b.mode = 'active'
  b.hold = 0.5
  world.run(30)
  a.hit(a.part('lowerArm', -1).position, { x: 0, y: 0, z: -20 })
  b.hit(b.part('chest').position, { x: 30, y: 0, z: 0 })
  let hash = SEED
  for (let f = 0; f < 200; f++) {
    world.run(1)
    if (f === 100) b.fall()
    hash = foldPoses([a, b], hash)
  }
  assert.equal(visits(), before, 'no reflex ran: the plain drive alone')
  assert.equal(hash.toString(16), PLAIN_ACTIVE)
})

test('a ragdoll the level of detail let go of runs no reflex', async () => {
  const world = await ragdollWorld({ ragdolls: 1 })
  const near = world.place(0, 0).ragdoll,
    far = world.place(0, -30).ragdoll
  near.mode = far.mode = 'active'
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number
  world.run(30)
  assert.deepEqual([near.demoted, far.demoted], [false, true])
  // Standing still, the near one sleeps and its reflexes rest with it; touched at each step, they
  // answer at each.
  const touch = () => near.hit(near.part('chest').position, { x: 0, y: 0, z: -0.01 })
  const before = visits()
  for (let f = 0; f < 60; f++) {
    touch()
    world.run(1)
  }
  assert.equal(visits() - before, 60, 'one controller a step: the near one alone')
  // Left alone, it comes to rest, and its reflexes cost nothing then.
  world.run(120)
  const resting = visits()
  world.run(30)
  assert.ok(near.settled, 'at rest')
  assert.equal(visits() - resting, 0, 'asleep and asked nothing, its reflexes run not at all')
  near.reflexes = NO_REFLEXES
  const off = visits()
  world.run(30)
  assert.equal(visits() - off, 0, 'with its reflexes off, none: the demoted one runs none either')
})

test('a hit on a ragdoll at rest is answered in the step that takes it', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  // Its stagger off, the hit makes no part yield: the hit alone asks its reflexes again.
  ragdoll.reflexes = { stagger: 0 }
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number
  world.run(2)
  ragdoll.mode = 'active'
  world.run(120)
  const resting = visits()
  world.run(10)
  assert.ok(ragdoll.settled, 'at rest')
  assert.equal(visits() - resting, 0, 'at rest, its reflexes run not')
  ragdoll.hit(ragdoll.part('chest').position, { x: 0, y: 0, z: -1 })
  const hit = visits()
  world.run(1)
  assert.equal(visits() - hit, 1, 'the step that takes the hit runs its reflexes')
})

/** The digest of a fall with every reflex on, from a hard shove to its rest. */
async function fallDigest() {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  world.run(2)
  ragdoll.mode = 'active'
  world.run(20)
  shove(ragdoll, [0, 0, -1], 180)
  let hash = SEED
  for (let f = 0; f < 240; f++) {
    world.run(1)
    hash = foldPoses([ragdoll], hash)
  }
  return hash
}

test('the same input gives the same reflexes, bit for bit', async () => {
  assert.equal(await fallDigest(), await fallDigest())
})
