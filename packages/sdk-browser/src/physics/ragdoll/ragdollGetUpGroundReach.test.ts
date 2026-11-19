// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`), raised onto a slab and its targets held still, reads
// its ground again for, its casts counted (`castsOf`): a body added within the box its bodies fill
// — each also where it is read, raised onto a floor of its clip's own —, a kinematic body moving
// there on a channel one of its parts stops on — never a body added far from it, nor one moving
// through it on a channel its parts only sense or ignore. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { CollisionOptions } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import { block, centreOf, STEP, type World } from './ragdollBehaviour.fixture.ts'
import {
  alongArm,
  HAND,
  laidArm,
  raisePose,
  runOn,
  setOnGround,
  topOf,
} from './ragdollGetUpGroundArm.fixture.ts'
import { capsuleIn, castsOf, lowOf, mm } from './ragdollGetUpGround.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A slab laid under the whole arm, m thick: over its upper arm's lowest point (5 mm up) by
 *  2.5 cm, what the arm is raised onto. */
const SLAB = 0.03

/** The arm of `laidArm` — `before(ragdoll)` run once it is made, when given —, a static slab
 *  `SLAB` thick laid under it, set on its ground and raised onto the slab ten frames since, still:
 *  its world, its ragdoll and the reader of its module's casts. */
async function onSlab(before?: (ragdoll: Ragdoll) => void) {
  const { world, ragdoll, arm, pose } = await laidArm(before)
  const [root, hand] = [centreOf(ragdoll, 0), centreOf(ragdoll, HAND)]
  block(world, [1, SLAB, 1], [(root.x + hand.x) / 2, SLAB / 2, (root.z + hand.z) / 2])
  setOnGround(world, arm)
  const risen = runOn(world, 10)
  assert.ok(risen && risen[1] - pose[1] > SLAB / 2, 'it rose onto the slab')
  return { world, ragdoll, casts: castsOf(world) }
}

/** A cube's side, m, and how far from the arm, m, the cubes added at each step lie. */
const CUBE = 0.02
const FAR = 5

test('raised onto a slab, its targets still: a body added 5 m from it at each step — no cast; one added within the box its bodies fill — its ground read again', async () => {
  const { world, ragdoll, casts } = await onSlab()
  const before = casts()
  for (let f = 0; f < 10; f++) {
    block(world, [CUBE, CUBE, CUBE], [FAR + 2 * CUBE * f, CUBE / 2, FAR])
    runOn(world, 1)
  }
  assert.equal(casts() - before, 0, 'a body added 5 m from it at each of 10 steps: casts')
  // On the slab beside its forearm: within its bounds a centimetre, clear of its capsule.
  const { hand } = alongArm(ragdoll)
  block(world, [CUBE, CUBE, CUBE], [hand.centre.x, SLAB + CUBE / 2, hand.centre.z + hand.radius])
  const near = casts()
  runOn(world, 1)
  assert.ok(casts() > near, 'a body added beside its forearm, within its bounds: no cast')
})

/** A kinematic box's side, m, and how fast it slides across the arm's forearm, m/s: from half a
 *  metre to one side of it to as far to the other, over a second. */
const BOX = 0.1
const SPEED = 1
const CROSSING = Math.round(1 / (SPEED * STEP))

/** A kinematic box `BOX` wide of `collision` on the slab, slid across `ragdoll`'s forearm at
 *  `SPEED`, its node moved each frame as a page moves one: the casts of `world`'s module over the
 *  crossing (`casts`). */
function crossed(world: World, ragdoll: Ragdoll, casts: () => number, collision: CollisionOptions) {
  const { hand } = alongArm(ragdoll)
  const box = block(world, [BOX, BOX, BOX], [hand.centre.x, SLAB + BOX / 2, hand.centre.z - 0.5])
  box.physics = { type: 'kinematic', collision }
  runOn(world, 2)
  const before = casts()
  for (let f = 0; f < CROSSING; f++) {
    box.position.z += SPEED * STEP
    runOn(world, 1)
  }
  return casts() - before
}

/** Channels the arm's parts — a ragdoll's, as made — do not stop on: one they ignore, one they
 *  sense. */
const UNMET: readonly CollisionOptions[] = [{ channel: 'avatar' }, { responses: { prop: 'sense' } }]

test('raised onto a slab, its targets still: a kinematic box sliding across its forearm on a channel its parts only sense or ignore — no cast; on one its forearm alone stops — its ground read again', async () => {
  for (const collision of UNMET) {
    const { world, ragdoll, casts } = await onSlab()
    const across = crossed(world, ragdoll, casts, collision)
    assert.equal(across, 0, `a box of ${JSON.stringify(collision)} across it: casts`)
  }
  const { world, ragdoll, casts } = await onSlab((made) => {
    made.part(HAND).collision = { profile: 'ragdoll', responses: { avatar: 'stop' } }
  })
  const across = crossed(world, ragdoll, casts, { channel: 'avatar' })
  assert.ok(across > 0, 'a box on a channel its forearm alone stops across it: no cast')
})

/** How deep its targets are let down under a floor of their own laid at the world's floor's top,
 *  m: the arm lies 5 mm over the ground, its forearm a centimetre more (`laidArm`) — its capsules
 *  read 3.5 to 4.5 cm higher than they stand (`ragdollGrounded.cpp` ownDepth). */
const UNDER = 0.05
/** The centimetre over its capsules its ground is watched in (`START_OVER`); how far over its
 *  capsules raised onto that floor a thin slab is added, and how thin, m: within that centimetre
 *  over them. */
const WATCHED = 0.01
const OVER = 0.002
const THIN = 0.004

test('set on its ground, its targets let down 5 cm under a floor of their own at the world’s floor’s top and held still: a thin slab added a few millimetres over its capsules raised onto that floor, where its ground is read — centimetres over where they stand — its ground read again', async () => {
  const { world, ragdoll, arm, pose } = await laidArm()
  setOnGround(world, arm)
  const targets = pose.slice()
  // On that floor, the world's floor asks nothing of it: no lift, its bodies on its targets.
  raisePose(world, arm, targets, pose, -UNDER, 0)
  const bodies = runOn(world, 5)
  assert.ok(bodies, 'its bodies are written, set on its ground')
  const casts = castsOf(world)
  const still = casts()
  runOn(world, 3)
  assert.equal(casts() - still, 0, 'its targets still, nothing added: casts')
  // The highest top of its capsules where they stand, and raised by how deep its targets hold
  // each under that floor.
  let [stands, read] = [-Infinity, -Infinity]
  for (let k = 0; k < ragdoll.parts.length; k++) {
    const top = topOf(capsuleIn(ragdoll, bodies, k))
    stands = Math.max(stands, top)
    read = Math.max(read, top + Math.max(-lowOf(capsuleIn(ragdoll, targets, k)), 0))
  }
  assert.ok(read - stands > WATCHED, 'its capsules are read over the centimetre over them')
  const root = centreOf(ragdoll, 0)
  block(world, [0.1, THIN, 0.1], [root.x, read + OVER + THIN / 2, root.z])
  const added = casts()
  runOn(world, 1)
  assert.ok(
    casts() > added,
    `a slab added ${mm(OVER)} mm over its capsules where they are read, ${mm(read + OVER - stands)} mm over where they stand: no cast`,
  )
})
