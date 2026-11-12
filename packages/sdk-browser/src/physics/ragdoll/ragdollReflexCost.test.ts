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

/** A plain active ragdoll left to sleep on its still animation, then hit on a forearm: asleep,
 *  what its drive was applied (`jolt_drive_visits`) over 30 steps; the hit's first step's; and the
 *  digest of the 120 steps after the hit. */
async function sleptThenHit() {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.reflexes = NO_REFLEXES
  const drives = world.jolt.raw.exports.jolt_drive_visits as () => number
  world.run(2)
  ragdoll.mode = 'active'
  world.run(150)
  assert.ok(ragdoll.settled, 'at rest')
  const resting = drives()
  world.run(30)
  const asleep = drives() - resting
  ragdoll.hit(ragdoll.part('lowerArm', -1).position, { x: 0, y: 0, z: -20 })
  world.run(1)
  const woken = drives() - resting - asleep
  let hash = foldPoses([ragdoll], SEED)
  for (let f = 1; f < 120; f++) {
    world.run(1)
    hash = foldPoses([ragdoll], hash)
  }
  return { asleep, woken, digest: hash.toString(16) }
}

/** The digest `sleptThenHit` draws, pinned: what the simulation of a plain active ragdoll asleep,
 *  then hit, gives. */
const SLEPT_THEN_HIT_PIN = 'c82f3c09'

test('a plain active ragdoll that slept, then was hit, moves as pinned: any change of its simulation turns this red', async () => {
  assert.equal((await sleptThenHit()).digest, SLEPT_THEN_HIT_PIN)
})

test('asleep on a still animation, a plain active ragdoll is driven no more; the step that takes a hit drives it', async () => {
  const { asleep, woken } = await sleptThenHit()
  assert.equal(asleep, 0, 'asleep and asked nothing, no drive')
  assert.equal(woken, 1, 'driven in the step that takes the hit')
})

/** A fall from a hard shove, its head's guard at `protectHead`: the casts through the scene
 *  (`jolt_scene_cast_visits`) from the shove to its rest, and the digest of those steps. */
async function fallCasts(protectHead: number) {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  ragdoll.reflexes = { protectHead, getUp: 0 }
  const casts = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  world.run(2)
  ragdoll.mode = 'active'
  world.run(20)
  shove(ragdoll, [0, 0, -1], 180)
  const before = casts()
  let hash = SEED
  for (let f = 0; f < 240; f++) {
    world.run(1)
    hash = foldPoses([ragdoll], hash)
  }
  return { casts: casts() - before, digest: hash.toString(16) }
}

/** The digest `fallCasts(0)` draws, pinned: what the simulation of a fall with its head unguarded
 *  gives. */
const FALL_UNGUARDED_PIN = '4628cdee'

test('a fall with its head unguarded moves as pinned: any change of its simulation turns this red', async () => {
  assert.equal((await fallCasts(0)).digest, FALL_UNGUARDED_PIN)
})

test("its head unguarded, a fall casts its chest's path alone: under 0.7 of the guarded fall's casts", async () => {
  const [bare, guarded] = [await fallCasts(0), await fallCasts(1)]
  assert.ok(guarded.casts > 60, `the guarded fall casts both paths (${guarded.casts})`)
  assert.ok(
    bare.casts < 0.7 * guarded.casts,
    `unguarded ${bare.casts} casts, guarded ${guarded.casts}`,
  )
})
