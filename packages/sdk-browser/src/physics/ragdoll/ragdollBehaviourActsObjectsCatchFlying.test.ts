// A catch asked of what already flies within its reach (`ragdollActs.h` law 12, `readPath`): the
// test humanoid on its feet, a crate flung across before its shoulders from its right, within
// their reach as the catch is asked. Its hands read the crate's path from the next step on and meet
// it there: a hand closes on it in flight before it could have flown out of their reach, and holds
// it, the crate kept within an arm of a shoulder and the body on its feet — never swept after where
// the crate stood, step by step, its hands left behind it as it flew on. Lengths in metres, a frame
// one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { FRONT, made, STEP, withPerson } from './ragdollBehaviour.fixture.ts'
import {
  at,
  frames,
  jointOf,
  n,
  rankOf,
  reader,
  seconds,
  tuned,
} from './ragdollBehaviourBody.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The crate: its side, m, and its mass, kg. */
const SIDE = 0.18
const MASS = 2
/** Where it is flung from: before the middle of the body's shoulders and to their right, m, at
 *  their height; how fast across to their left, and up, m/s — nothing slows it in the air. */
const AHEAD = 0.4
const ASIDE = 0.45
const ACROSS = 4
const UP = 1.5
/** Frames it flies before the catch is asked: its path is read as it flies. */
const LEAD = 2
/** How long after the catch is asked the body is read, s: past `graspWithin`, the crate — had no
 *  hand closed on it — long flown out of its reach and falling away on its left. */
const READ = 0.55
/** The least share of `ACROSS` the crate still flies across at over the frame before a hand closes
 *  on it: caught in flight — not stopped first by an arm or its trunk, then taken. */
const IN_FLIGHT = 0.5

const FORE = new Vector3(FRONT[0], FRONT[1], FRONT[2])
const RIGHT = new Vector3(1, 0, 0)

/** `ragdoll`'s shoulder on `side` now: its upper arm's joint. */
const shoulderOf = (ragdoll: Ragdoll, side: -1 | 1) =>
  jointOf(ragdoll, rankOf(ragdoll, 'upperArm', side))

/** The middle of `ragdoll`'s shoulders now. */
const shouldersOf = (ragdoll: Ragdoll) =>
  shoulderOf(ragdoll, -1).add(shoulderOf(ragdoll, 1)).multiplyScalar(0.5)

/** How long after the catch is asked a hand holds the crate at the latest, s, its reach `reach` m
 *  from its shoulders: flying on, the crate is out of that reach within twice it over `ACROSS` —
 *  its speed across never changes in the air —, and a reaction (`body.reaction`) on top. */
const graspWithin = (reach: number) => (2 * reach) / ACROSS + tuned('body.reaction')

test('catchObject asked as a crate already flies across within its reach: a hand catches it in flight, in time, and holds it near, the body on its feet — never swept after where it stood', async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  assert.ok(ragdoll.is('standing'), 'on its feet first')
  const crate = new Mesh(box(SIDE, SIDE, SIDE), new Material('meshStandard'))
  crate.position
    .copy(shouldersOf(ragdoll))
    .addScaledVector(FORE, AHEAD)
    .addScaledVector(RIGHT, ASIDE)
  crate.physics = { type: 'dynamic', mass: MASS, damping: { linear: 0, angular: 0 } }
  // Launched as it is made.
  crate.physics!.velocity.set(-ACROSS, UP, 0)
  world.scene.add(crate)
  world.touch()
  // Its pose as the module steps it, read after each step (`poses[0]`), not where it was made.
  const run = reader(world, id, [crate])
  // Its speed across to the left over the step each of the reader's frames ends, m/s: from where
  // it stood the frame before.
  const across: number[] = []
  let was = run.poses[0].position.x
  const flies = (frame: number) => {
    across[frame] = (was - run.poses[0].position.x) / STEP
    was = run.poses[0].position.x
  }
  run.run(LEAD, flies)
  const reach = tuned('catching.reach') * ragdoll.measures.arm
  const asked = run.poses[0].position.clone().sub(shouldersOf(ragdoll))
  assert.ok(
    asked.length() <= reach && asked.dot(FORE) > 0,
    `the crate ${n(asked.length())} m from its shoulders as it is asked, its reach ${n(reach)}`,
  )
  ragdoll.act('catchObject', { object: crate })
  run.run(frames(READ), flies)
  const rose = run.rose.get(S.gripping)
  const gripped = rose === undefined ? undefined : rose - LEAD
  const within = graspWithin(reach)
  assert.ok(
    gripped !== undefined && seconds(gripped) <= within,
    `a hand closed on it after the catch was asked: ${at(gripped)}, ${n(within)} s at most`,
  )
  const where = run.poses[0].position
  const off = Math.min(
    where.distanceTo(shoulderOf(ragdoll, -1)),
    where.distanceTo(shoulderOf(ragdoll, 1)),
  )
  // In a hand, the crate's middle stands no further from its shoulder than the arm — the shoulder
  // to the hand's tip — and its half-diagonal, 0.16 m: asked within an arm and its side, 0.18 m.
  const held = ragdoll.measures.arm + SIDE
  const [gripping, standing] = [ragdoll.is('gripping'), ragdoll.is('standing')]
  const told = `held ${gripping}, the crate ${n(off)} m off a shoulder, ${n(held)} at most`
  assert.ok(gripping && off <= held, `it still holds it near at the end: ${told}`)
  assert.ok(standing, `it stays on its feet: ${told}`)
  // In flight as a hand closed: across at the frame before its grip rose (the reader's count).
  const flew = across[gripped + LEAD - 1]
  const least = IN_FLIGHT * ACROSS
  assert.ok(
    flew >= least,
    `across at ${n(flew)} m/s the frame before a hand closed on it, ${n(least)} at least`,
  )
})
