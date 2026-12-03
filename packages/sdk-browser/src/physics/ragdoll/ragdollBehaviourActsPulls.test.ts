// What pushes, pulls or saps a ragdoll as asked (`ragdollActs.h` laws 4 to 7 and 9), measured on
// the test humanoid: a stream asked toward a point blows each part toward that point from where it
// stands; a drag about a free body ties its rope to that body, which feels the pull and comes
// along; a drag toward what no body carries, written again as that moves, keeps what it reeled in;
// let go of before its muscles have gone, a body giving way comes round from what had gone; lying,
// a flailing body rocks its trunk by its muscles, never spun; a weakened body dodges no harder than
// its legs push. Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  block,
  centreOf,
  FRONT,
  made,
  STEP,
  wayOf,
  withPerson,
} from './ragdollBehaviour.fixture.ts'
import { frames, jointOf, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** Where the body stands across the world, m: off the origin, so a way read from the origin is no
 *  way to its point. */
const OFF = 5

test('a stream asked toward a point blows the body toward it, from where it stands — not along the origin’s line through it', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [OFF, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  // Water's weight: past what its feet hold.
  ragdoll.tuning = { stream: { density: 1000 } }
  const from = centreOf(ragdoll, 0).x
  ragdoll.act('stream', { at: { x: OFF - 3, y: 1, z: 0 } })
  world.run(frames(0.5))
  const moved = centreOf(ragdoll, 0).x - from
  assert.ok(
    moved < -0.05,
    `its pelvis went ${n(moved)} m along x, toward the point at x ${OFF - 3}`,
  )
})

/** A crate the body drags itself toward: its mass, kg, its side, m, and how far ahead it stands. */
const CRATE = 5
const SIDE = 0.4
const AHEAD = 3

test('dragged toward a free crate, its rope is tied to the crate: the crate feels the pull and comes toward the body', async () => {
  const { world, ragdoll, id } = await staged(ragdollBehaviour('dragged'))
  const crate = block(world, [SIDE, SIDE, SIDE], [0, SIDE / 2, -AHEAD], CRATE)
  world.touch()
  // The test world draws its ragdolls alone: the crate where the simulation has it, read off the
  // module's poses (`reader`).
  const run = reader(world, id, [crate])
  run.run(10)
  const from = run.poses[0].position.z
  ragdoll.act('drag', { object: crate, part: ragdoll.part('hand', 1), value: 1 })
  run.run(frames(2))
  const came = run.poses[0].position.z - from
  assert.ok(came >= 0.2, `the crate came ${n(came)} m toward the body`)
})

/** A slow drag's speed, legs a second: a frame's reel of it, a rope tied anew each frame, pulls far
 *  under `pull.force`; and how long it is drawn, s. */
const SLOW = 0.1
const DRAWN = 8

/** The humanoid of row `dragged` drawn at `SLOW` toward a node no body carries, `AHEAD` past its
 *  right hand along its arm as it lies — from its shoulder through its hand, across the ground: its
 *  rope swings no arm round before it draws the body, wherever its lying put the arm —, `jiggled`,
 *  moved a millimetre across that line each frame, so the page writes the drag again: how far its
 *  pelvis came along that line over `DRAWN` s, m. */
async function drawnIn(jiggled: boolean) {
  const { world, ragdoll } = await staged(ragdollBehaviour('dragged'))
  const hand = ragdoll.part('hand', 1)
  const shoulder = jointOf(ragdoll, ragdoll.part('upperArm', 1).index),
    at = centreOf(ragdoll, hand.index)
  const way = new Vector3(at.x - shoulder.x, 0, at.z - shoulder.z).normalize()
  const end = new Vector3(at.x + way.x * AHEAD, 0.5, at.z + way.z * AHEAD)
  const node = new Object3D()
  node.position.copy(end)
  world.scene.add(node)
  const from = centreOf(ragdoll, 0).dot(way)
  ragdoll.act('drag', { object: node, part: hand, value: SLOW })
  for (let f = 0; f < frames(DRAWN); f++) {
    const side = jiggled ? (f % 2 ? 0.001 : -0.001) : 0
    node.position.set(end.x - way.z * side, end.y, end.z + way.x * side)
    world.run(1)
  }
  return centreOf(ragdoll, 0).dot(way) - from
}

test('a drag toward what no body carries, written again each frame as that moves, keeps what it reeled in: it draws the body as one written once does', async () => {
  const [once, again] = [await drawnIn(false), await drawnIn(true)]
  const told = `drawn ${n(once)} m written once, ${n(again)} m written again each frame`
  assert.ok(once >= 0.1, `written once, it drew the body in (${told})`)
  assert.ok(again >= 0.8 * once, `written again, as far (${told})`)
})

/** The humanoid of row `dodge` asked to dodge along +x — at a tenth of its health (`weak`), its
 *  legs then pushing a tenth as hard, `roll.brake` 1.5 —, every act eased in at once: the fastest
 *  its pelvis went that way over 0.3 s, m/s. */
async function dodged(weak: boolean) {
  const { world, ragdoll } = await staged(ragdollBehaviour('dodge'))
  ragdoll.tuning = { body: { ease: 0.02 }, roll: { brake: 1.5 }, health: { floor: 0 } }
  world.run(frames(0.5))
  if (weak) ragdoll.act('health', { value: 0.1 })
  ragdoll.act('dodge', { toward: { x: 1, y: 0, z: 0 } })
  let [was, fastest] = [centreOf(ragdoll, 0).x, 0]
  for (let f = 0; f < frames(0.3); f++) {
    world.run(1)
    const x = centreOf(ragdoll, 0).x
    fastest = Math.max(fastest, (x - was) / STEP)
    was = x
  }
  return fastest
}

test('a weakened body dodges no harder than its legs push: the acts that weaken it weigh on its push off the ground', async () => {
  const [whole, weak] = [await dodged(false), await dodged(true)]
  const told = `its pelvis at ${n(whole)} m/s whole, ${n(weak)} m/s at a tenth of its health`
  assert.ok(whole >= 0.5, `it dodged (${told})`)
  assert.ok(weak <= 0.75 * whole, `the weakened body pushed itself less (${told})`)
})

test('let go of before its muscles have gone, a body giving way comes round from what had gone: it stays on its feet', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('knockout'))
  // Its muscles gone over 5 s: a fifth of them after one.
  ragdoll.act('giveWay', { value: 5 })
  world.run(frames(1))
  assert.ok(ragdoll.is('standing'), 'on its feet as its muscles go')
  ragdoll.act('giveWay', null)
  world.run(frames(2))
  assert.ok(ragdoll.is('standing') && !ragdoll.is('fallen'), 'it came round on its feet')
})

test('lying, a flailing body rocks its trunk about its length by its muscles: it rolls each way, never spun over and over', async () => {
  const { world, ragdoll } = await staged({ ...ragdollBehaviour('onFire'), from: 'lying' })
  ragdoll.act('flail')
  // Its chest's roll about its length, unwound frame by frame from where it lay, rad.
  const chest = rankOf(ragdoll, 'chest')
  const rollOf = () =>
    Math.atan2(wayOf(ragdoll, chest, [1, 0, 0]).y, wayOf(ragdoll, chest, FRONT).y)
  const rolls = [0]
  let was = rollOf()
  for (let f = 0; f < frames(3); f++) {
    world.run(1)
    const now = rollOf()
    rolls.push(rolls[rolls.length - 1] + Math.atan2(Math.sin(now - was), Math.cos(now - was)))
    was = now
  }
  const [most, least, net] = [maxOf(rolls), minOf(rolls), rolls[rolls.length - 1]]
  assert.ok(most - least >= 0.1, `it rocked ${n(most - least)} rad about its length`)
  assert.ok(Math.abs(net) < 2 * Math.PI, `it turned ${n(net)} rad in all: no spin of its own`)
})
