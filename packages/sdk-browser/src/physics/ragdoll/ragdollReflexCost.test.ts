import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  FELLS,
  FNV_SEED,
  foldPoses,
  NO_REFLEXES,
  plainActiveDigest,
  shove,
  standing,
} from './ragdollReflexes.fixture.ts'

/** What the scene below drew, frame by frame — two active ragdolls, one held at half, both hit,
 *  the second let go limp —, every reflex at 0: their controller never runs (`jolt_reflex_visits`),
 *  the drive is the plain active ragdoll's. Equal on Jolt v5.6.0 to develop's module before the
 *  reflexes (d9ad1546c9, e16e71b3); recorded again on Jolt 6a985659, whose contacts' friction
 *  moved every step; again on the modules built at a65f3143cc, whose parts cast along their
 *  motion (59d697adcf) — it read 'e72b2104' on those of c2ac1abd04, after the physics built since
 *  its recording at c8aab756d4 —; and again on those built at 50e47036e1, whose parts run at the
 *  masses the page holds within twice their parent's (2c5a5267b9), their inertia conditioned to
 *  their arms (50e47036e1); and again on the world's 5 mm penetration slop, which its parts land
 *  and rest at ('d484e9ec' at 2 cm before). That the drive is the plain one is the visits' count,
 *  unmoved. */
const PLAIN_ACTIVE = 'a03986ad'

test('every reflex at 0 drives a ragdoll bit for bit as the plain active ragdoll did', async () => {
  const world = await ragdollWorld()
  const a = world.place(0, 0).ragdoll,
    b = world.place(2, 0).ragdoll
  a.reflexes = NO_REFLEXES
  b.reflexes = NO_REFLEXES
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number,
    before = visits()
  const hash = plainActiveDigest(world, a, b)
  assert.equal(visits(), before, 'no reflex ran: the plain drive alone')
  assert.equal(hash, PLAIN_ACTIVE)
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
  // Its stagger off, the hit makes no part yield: the hit alone asks its reflexes again.
  const { world, ragdoll } = await standing({ reflexes: { stagger: 0 }, frames: 120 })
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number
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
  const { world, ragdoll } = await standing({ frames: 20 })
  shove(ragdoll, [0, 0, -1], FELLS)
  let hash = FNV_SEED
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
 *  what its drive was applied (`jolt_drive_visits`) over 30 steps, and the hit's first step's. */
async function sleptThenHit() {
  const { world, ragdoll } = await standing({ reflexes: NO_REFLEXES, frames: 150 })
  const drives = world.jolt.raw.exports.jolt_drive_visits as () => number
  assert.ok(ragdoll.settled, 'at rest')
  const resting = drives()
  world.run(30)
  const asleep = drives() - resting
  ragdoll.hit(ragdoll.part('lowerArm', -1).position, { x: 0, y: 0, z: -20 })
  world.run(1)
  return { asleep, woken: drives() - resting - asleep }
}

test('asleep on a still animation, a plain active ragdoll is driven no more; the step that takes a hit drives it', async () => {
  const { asleep, woken } = await sleptThenHit()
  assert.equal(asleep, 0, 'asleep and asked nothing, no drive')
  assert.equal(woken, 1, 'driven in the step that takes the hit')
})

/** A fall from a hard shove, its head's guard at `protectHead`: the casts through the scene
 *  (`jolt_scene_cast_visits`) from the shove to its rest. */
async function fallCasts(protectHead: number) {
  const { world, ragdoll } = await standing({ reflexes: { protectHead, getUp: 0 }, frames: 20 })
  const casts = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  shove(ragdoll, [0, 0, -1], FELLS)
  const before = casts()
  world.run(240)
  return { casts: casts() - before }
}

test("its head unguarded, a fall casts its chest's path alone: under 0.7 of the guarded fall's casts", async () => {
  const [bare, guarded] = [await fallCasts(0), await fallCasts(1)]
  assert.ok(guarded.casts > 60, `the guarded fall casts both paths (${guarded.casts})`)
  assert.ok(
    bare.casts < 0.7 * guarded.casts,
    `unguarded ${bare.casts} casts, guarded ${guarded.casts}`,
  )
})
