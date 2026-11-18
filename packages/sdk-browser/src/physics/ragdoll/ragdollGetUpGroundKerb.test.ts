// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets written raw, stands on, at the
// module's own level: a kerb under it, a board taken from under it or left there, a platform
// rising and a block set under a part of it held still, which it rises on. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { writeRagdollPose } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import { block, STEP, type World } from './ragdollBehaviour.fixture.ts'
import {
  boxAt,
  HAND,
  KERB,
  laidArm,
  runOn,
  setOnGround,
  topOf,
  watchArm,
} from './ragdollGetUpGroundArm.fixture.ts'
import {
  capsuleIn,
  capsuleNow,
  depthOf,
  FIRST_FALL,
  mm,
  nameOf,
  SINK,
  surfaceOf,
} from './ragdollGetUpGround.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A static box `height` tall under the whole of part `k` of `ragdoll` as it stands, reaching past
 *  it every way as far as it is tall — the part lies more over it than beside it —: its mesh and
 *  its surface. */
function boxUnder(world: World, ragdoll: Ragdoll, k: number, height: number) {
  const { centre, line, halfHeight, radius } = capsuleNow(ragdoll, k)
  const reach = (along: number) => Math.abs(along) * halfHeight + radius + height
  const size = [2 * reach(line.x), height, 2 * reach(line.z)]
  return boxAt(world, size, [centre.x, height / 2, centre.z])
}

test('a kerb under a hand lying lower than its top — a hand carried onto it from beside, a kerb set under it —: set on its ground, the arm rises onto it, no part of it in it', async () => {
  const { world, ragdoll, arm } = await laidArm()
  const top = topOf(capsuleNow(ragdoll, HAND))
  assert.ok(top < KERB, `its hand's top lies under the kerb's (${mm(top)} mm)`)
  const kerb = boxUnder(world, ragdoll, HAND, KERB)
  setOnGround(world, arm)
  let bodies: Float32Array | null = null
  const worst = { depth: -Infinity, part: '', frame: 0 }
  for (let f = 0; f < 30; f++) {
    bodies = runOn(world, 1, bodies)
    if (!bodies) continue
    ragdoll.parts.forEach((part, k) => {
      const depth = depthOf(capsuleIn(ragdoll, bodies!, k), kerb.surface)
      if (depth > worst.depth) Object.assign(worst, { depth, part: nameOf(part), frame: f })
    })
  }
  assert.ok(bodies, 'its bodies are written, set on its ground')
  const { depth, part, frame } = worst
  assert.ok(
    depth < SINK,
    `its ${part} went ${mm(depth)} mm into the kerb, ${frame} frames after it was set on its ground`,
  )
})

/** A board under the hand, m thick: under the forearm's top, over its lowest point — what it comes
 *  down on, as any ground. */
const BOARD = 0.05

/** The arm of `laidArm`, a board under its hand (`boxUnder`), set on its ground ten frames since:
 *  risen onto the board, its bodies as the last of them wrote them (`runOn`). */
async function onBoard() {
  const laid = await laidArm()
  const board = boxUnder(laid.world, laid.ragdoll, HAND, BOARD)
  setOnGround(laid.world, laid.arm)
  return { ...laid, board, bodies: runOn(laid.world, 10) }
}

test('raised onto a board under its hand, its targets still, the board taken away: it comes down onto the ground — then, raised by none and still, it casts nothing', async () => {
  const { world, pose, board, bodies: risen } = await onBoard()
  // How far its root stands over where the animation holds it.
  const raised = (bodies: Float32Array | null) => bodies![1] - pose[1]
  assert.ok(risen && raised(risen) > BOARD / 2, `it rose onto the board (${mm(raised(risen))} mm)`)
  board.mesh.removeFromParent()
  const down = runOn(world, 30, risen)
  assert.ok(
    raised(down) < SINK,
    `the board taken away, its targets still, it came down onto the ground: still ${mm(raised(down))} mm over its pose`,
  )
  const casts = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  const before = casts()
  runOn(world, 10, down)
  assert.equal(casts() - before, 0, 'down on the ground, raised by none, its targets still')
})

test('raised onto a board under its hand, its targets still and the board left where it is: it stands on it and reads its ground no more — no cast while nothing it stands on moves, wakes or goes', async () => {
  const { world, pose, bodies: risen } = await onBoard()
  const raised = (bodies: Float32Array | null) => bodies![1] - pose[1]
  assert.ok(risen && raised(risen) > BOARD / 2, `it rose onto the board (${mm(raised(risen))} mm)`)
  const casts = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  const before = casts()
  const still = runOn(world, 10, risen)
  assert.equal(
    casts() - before,
    0,
    'on the board where it was, its targets still: casts over 10 frames',
  )
  assert.ok(raised(still) > BOARD / 2, `it stands on the board still (${mm(raised(still))} mm)`)
})

/** How fast its pose rises off the board, m/s, for half a second: slower than a body let go falls
 *  at its first step — what lifts it shrinks slowly, the board holding it up. */
const RISING = 0.02

test('standing on a board as its pose rises slowly off it, the board taken away: it comes down from rest, no speed kept from the while the board held it', async () => {
  const { world, arm, pose: targets, board, bodies: risen } = await onBoard()
  let bodies = risen
  const rise = (frames: number) => {
    for (let f = 0; f < frames; f++) {
      for (let at = 1; at < targets.length; at += PART_POSE_WORDS) targets[at] += RISING * STEP
      writeRagdollPose(world.writer, arm.id, 1, targets)
      bodies = runOn(world, 1, bodies)
    }
  }
  rise(Math.round(0.5 / STEP))
  assert.ok(bodies && bodies[1] - targets[1] > BOARD / 2, 'it stands on the board')
  const stood = bodies![1]
  board.mesh.removeFromParent()
  rise(1)
  const drop = stood - bodies![1]
  assert.ok(
    drop <= FIRST_FALL,
    `the board taken away, its root came down ${mm(drop)} mm in one step: more than the ${mm(FIRST_FALL)} mm a body let go falls from rest in one`,
  )
})

/** A box on the ground under the middle of part `k` of `ragdoll` where its body stands in `bodies`,
 *  `height` tall: along it half its capsule's core, across it twice its width — under that part
 *  more than beside it, under none of the arm's other part nor of the board under its hand —: its
 *  size and centre. */
function underMiddle(ragdoll: Ragdoll, bodies: Float32Array, k: number, height: number) {
  const { centre, halfHeight, radius } = capsuleIn(ragdoll, bodies, k)
  return { size: [halfHeight, height, 4 * radius], at: [centre.x, height / 2, centre.z] }
}

/** A platform's deck under the upper arm, m thick, how fast it rises, m/s, and for how long, s: a
 *  lift's, half a millimetre a step — under the depth a part may be in what it is over (`SINK`):
 *  its ground read before the step, the deck goes on by that step's rise —, past the upper arm's
 *  lowest point, raised onto the board, by some 3 cm. */
const DECK = 0.01
const LIFTING = 0.03
const LIFTED = 2

test('raised onto a board under its hand, its targets still, a platform rising under its upper arm: it rises on the platform — no part of it in it', async () => {
  const { world, ragdoll, pose, bodies: risen } = await onBoard()
  assert.ok(risen && risen[1] - pose[1] > BOARD / 2, 'it rose onto the board')
  const { size, at } = underMiddle(ragdoll, risen!, 0, DECK)
  const deck = block(world, size, at)
  deck.physics = { type: 'kinematic' }
  let bodies: Float32Array | null = risen
  let deepest = -Infinity
  for (let f = 0; f < Math.round(LIFTED / STEP); f++) {
    // Raised as a page raises one: its node each frame, the simulation moving its body there.
    deck.position.y += LIFTING * STEP
    bodies = runOn(world, 1, bodies)
    const surface = surfaceOf('platform', size, [at[0], deck.position.y, at[2]])
    for (let k = 0; k < ragdoll.parts.length; k++)
      deepest = Math.max(deepest, depthOf(capsuleIn(ragdoll, bodies!, k), surface))
  }
  assert.ok(
    deepest < SINK,
    `its targets still, a part of it went ${mm(deepest)} mm into the platform rising under it`,
  )
})

/** How far a block set down under the upper arm, raised onto the board, reaches up into it, m: a
 *  centimetre over its lowest point. */
const REACHING = 0.01

test('raised onto a board under its hand, its targets still, a block set down under its upper arm reaching into it: it rises onto the block — no part of it in it', async () => {
  const { world, ragdoll, pose, bodies: risen } = await onBoard()
  assert.ok(risen && risen[1] - pose[1] > BOARD / 2, 'it rose onto the board')
  const upper = capsuleIn(ragdoll, risen!, 0)
  const lowest = upper.centre.y - Math.abs(upper.line.y) * upper.halfHeight - upper.radius
  const { size, at } = underMiddle(ragdoll, risen!, 0, lowest + REACHING)
  const added = boxAt(world, size, at, 0, 'block')
  const { deepest } = watchArm(world, ragdoll, pose, [added.surface], 10)
  assert.ok(
    deepest < SINK,
    `its targets still, a part of it went ${mm(deepest)} mm into the block set under it`,
  )
})
