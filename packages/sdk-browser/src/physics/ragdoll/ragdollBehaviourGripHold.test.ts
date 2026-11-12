// A gripping arm standing (`ragdollGrab.cpp` laidAt, holdGrip, `ragdoll.cpp` pose): its hand laid
// on what it grips, held by its muscles and the grip alone, not drawn back to the animation, and
// let go of when the body is put elsewhere at once. Realism: a hand laid on a box does not knock it
// away, and keeps it where it is; a hand on a rail stays there and the body stands; a person
// carried off lets go and reaches for it again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  angleOf,
  block,
  made,
  minus,
  personJoints,
  STEP,
  tipOf,
  tune,
} from './ragdollBehaviour.fixture.ts'
import { at, jointOf, massCentreOf, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** Frames it stands first; the longest its right hand takes to grip, s; seconds it then holds. */
const SETTLE = 30
const GRIP_WAIT = 1.5
const HOLD = 2
/** A table before its right side, its top 1 m up, and a 2 kg box on it, 0.2 m: the box's top's
 *  middle 0.46 m from the right shoulder, down and ahead. */
const TABLE = { size: [0.6, 1, 0.4], at: [0.18, 0.5, -0.35] }
const BOX = { side: 0.2, at: new Vector3(0.18, 1.1, -0.3), mass: 2 }
const BOX_TOP = BOX.at.clone().add(new Vector3(0, BOX.side / 2, 0))

/**
 * The humanoid standing, balance on, its `grab.near` `near` arms when given, its right hand gripping
 * `point` at pull 0 — on the box of `mass` kg on the table when `onBox`, else a point of the world
 * —, run until it grips (`GRIP_WAIT` at most): its world, ragdoll, model and reader (the box its
 * first body read), the table and the box, whether it gripped, and how far the box was moved by then.
 */
async function gripping(onBox: boolean, mass = BOX.mass, point = BOX_TOP, near?: number) {
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, 0, 0], { asset: personJoints })
  if (near !== undefined) tune(world, id, { grab: { near } })
  ragdoll.reflexes = { getUp: 0 }
  ragdoll.mode = 'active'
  const meshes: Mesh[] = []
  const run = reader(world, id, meshes)
  run.run(SETTLE)
  let box: Mesh | undefined, table: Mesh | undefined
  if (onBox) {
    table = block(world, TABLE.size, TABLE.at)
    box = block(world, [BOX.side, BOX.side, BOX.side], BOX.at.toArray(), mass)
    meshes.push(box)
    run.run(1)
  }
  const rest = BOX.at.clone()
  ragdoll.grab(point, box ? { object: box, hands: 1 } : { hands: 1 })
  for (let f = 0; f < Math.round(GRIP_WAIT / STEP) && !run.has(S.gripping); f++) run.run(1)
  const nudged = box ? run.poses[0].position.distanceTo(rest) : 0
  return { world, ragdoll, model, run, table, box, gripped: run.has(S.gripping), nudged }
}

/** How far the box gripped at pull 0 may move, and the tip from the point it gripped, metres. */
const BOX_KEPT = 0.05
const TIP_KEPT = 0.02

// The hand is laid on the box, slowing onto its top: it does not strike it away first.
test('standing, its right hand gripping a 2 kg box on a table at pull 0: the box moves under 5 cm as it grips, and over 2 s', async () => {
  const { run, gripped, nudged } = await gripping(true)
  assert.ok(gripped, `it never gripped the box, moved ${n(nudged)} m`)
  assert.ok(nudged <= BOX_KEPT, `the box moved ${n(nudged)} m before it was gripped`)
  const from = run.poses[0].position.clone()
  let moved = 0
  run.run(Math.round(HOLD / STEP), () => {
    moved = Math.max(moved, run.poses[0].position.distanceTo(from))
  })
  assert.ok(moved <= BOX_KEPT, `the box moved ${n(moved)} m from where it was gripped`)
})

/** A point 6 cm under the box's top, 0.49 m from the right shoulder (0.18, 1.55, 0): the way there
 *  meets the top 7.2 cm short of it; and a grab.near, arms, that bounds a touch on a point of the
 *  world closer than that — the hand's length 0, its end's radius 4 cm and 1 cm. */
const INSIDE = new Vector3(0.18, 1.14, -0.27)
const NEAR = 0.02

// The point says where to reach; a body named is gripped wherever its end touches it.
test('standing, its right hand asked a point 6 cm inside the 2 kg box: it lays its end on the top and grips the box', async () => {
  const { gripped, nudged } = await gripping(true, BOX.mass, INSIDE, NEAR)
  assert.ok(gripped, `it never gripped the box, moved ${n(nudged)} m`)
  assert.ok(nudged <= BOX_KEPT, `the box moved ${n(nudged)} m before it was gripped`)
})

// The hand closes on the point as it grips: its tip is held there, not where it stood as it closed.
test('standing, its right hand gripping a point of the world at pull 0: over 2 s its tip stays within 2 cm of the point, and it never stumbles', async () => {
  const { ragdoll, run, gripped } = await gripping(false)
  assert.ok(gripped, 'it never gripped the point')
  const lower = rankOf(ragdoll, 'lowerArm', 1)
  let off = 0
  run.run(Math.round(HOLD / STEP), () => {
    off = Math.max(off, tipOf(ragdoll, lower).distanceTo(BOX_TOP))
  })
  assert.ok(off <= TIP_KEPT, `its tip left the point it gripped by ${n(off)} m`)
  assert.ok(!run.rose.has(S.stumbling), `it stumbled at ${at(run.rose.get(S.stumbling))}`)
})

/** How far its model is carried along `x` in one frame, metres: past the module's 1 m teleport. */
const CARRIED = -3
/** Seconds it is watched after; how near its target its centre of mass then stands across up — its
 *  pelvis goes where its arm's weight, swung from the box to its side, asks —, how far the box may
 *  move, metres; how far its arm may point off the box, rad. */
const AFTER = 0.5
const STANDS = 0.05
const BOX_STAYS = 0.01
const REACHES = 0.35

test('gripping the box, its model carried 3 m at once: the grip opens in that step, the box stays, it stands there within 0.5 s and reaches for the box again', async () => {
  const { ragdoll, model, run, gripped } = await gripping(true)
  assert.ok(gripped, 'it never gripped the box')
  const box = run.poses[0].position.clone()
  const target = massCentreOf(ragdoll).add(new Vector3(CARRIED, 0, 0))
  model.position.x += CARRIED
  const moved = run.frame
  run.run(Math.round(AFTER / STEP))
  const opened = run.fell.get(S.gripping)
  assert.ok(
    opened !== undefined && opened - moved <= 1,
    `its grip opened ${opened === undefined ? 'never' : `${opened - moved} frames after it was carried`}`,
  )
  const left = run.poses[0].position.distanceTo(box)
  assert.ok(left <= BOX_STAYS, `the box moved ${n(left)} m`)
  const centre = massCentreOf(ragdoll)
  const off = Math.hypot(centre.x - target.x, centre.z - target.z)
  assert.ok(off <= STANDS, `its centre of mass ${n(off)} m from where it was carried to`)
  const shoulder = jointOf(ragdoll, rankOf(ragdoll, 'upperArm', 1))
  const way = angleOf(
    minus(tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', 1)), shoulder),
    minus(run.poses[0].position, shoulder),
  )
  assert.ok(way <= REACHES, `its right arm ${n(way)} rad off the way to the box`)
  assert.ok(!run.has(S.gripping), 'it grips again')
})

// What it grips again once put back is watched as its first grip was: taken out of the world,
// what it holds leaves no joint on the hand.
test('gripping the box, its model carried 3 m away and back at once: it grips the box again; the box taken out, the grip opens and it steps on', async () => {
  const { world, ragdoll, model, run, box, gripped } = await gripping(true)
  assert.ok(gripped, 'it never gripped the box')
  for (const way of [CARRIED, -CARRIED]) {
    model.position.x += way
    run.run(1)
  }
  for (let f = 0; f < Math.round(GRIP_WAIT / STEP) && !run.has(S.gripping); f++) run.run(1)
  assert.ok(run.has(S.gripping), 'put back, it never gripped the box again')
  world.scene.remove(box!)
  world.touch()
  run.run(2)
  assert.ok(!run.has(S.gripping), 'its grip still closed after the box was taken out')
  run.run(30, () => {
    const parts = ragdoll.parts.map((part) => part.position)
    assert.ok(
      parts.every(({ x, y, z }) => Number.isFinite(x + y + z)),
      'a part went astray',
    )
  })
})

/** The heavy box's mass, kg: more than the body's 68 kg, it holds on to it as to a rail. */
const HEAVY = 200

// What it cannot carry it does not weigh: its balance leaves the box out, as a rail's weight.
test('standing, its right hand gripping a 200 kg box on a table: over 2 s its centre of mass stays within 3 cm, and it never stumbles', async () => {
  const { ragdoll, run, gripped } = await gripping(true, HEAVY)
  assert.ok(gripped, 'it never gripped the box')
  const from = massCentreOf(ragdoll)
  let drift = 0
  run.run(Math.round(HOLD / STEP), () => {
    const centre = massCentreOf(ragdoll)
    drift = Math.max(drift, Math.hypot(centre.x - from.x, centre.z - from.z))
  })
  assert.ok(drift <= 0.03, `its centre of mass moved ${n(drift)} m across up`)
  assert.ok(!run.rose.has(S.stumbling), `it stumbled at ${at(run.rose.get(S.stumbling))}`)
})

/** Seconds the box hangs in its hand once the table is gone; frames the body is let go of by the
 *  level of detail; seconds it is watched once released, and how far the box falls by then, m. */
const HUNG = 0.5
const PAUSED = 60
const DROPPED = 0.5
const FALLS = 0.3

// The level of detail lets a limp body sleep where it is: what it holds fast sleeps with it, and
// let go of there, it falls as it would from a hand awake.
test('the box hanging in its hand, the body let go limp past the simulation range: it and the box still within 1 mm; released then, the box falls', async () => {
  const { world, ragdoll, run, table, gripped } = await gripping(true)
  assert.ok(gripped, 'it never gripped the box')
  world.scene.remove(table!)
  world.touch()
  run.run(Math.round(HUNG / STEP))
  ragdoll.fall()
  world.view.reach = 3
  for (let f = 0; f < PAUSED && !ragdoll.demoted; f++) run.run(1)
  assert.ok(ragdoll.demoted, 'past the simulation range, it was let go of')
  // Still from the frame it is let go of, whichever frame took its fall.
  const box = run.poses[0].position.clone()
  const parts = ragdoll.parts.map((part) => part.position.clone())
  let moved = 0
  run.run(PAUSED, () => {
    const off = ragdoll.parts.map((part, k) => part.position.distanceTo(parts[k]))
    moved = Math.max(moved, maxOf(off), run.poses[0].position.distanceTo(box))
  })
  assert.ok(moved <= 0.001, `let go of asleep, a part or the box moved ${n(moved, 4)} m`)
  ragdoll.release()
  run.run(Math.round(DROPPED / STEP))
  const fell = box.y - run.poses[0].position.y
  assert.ok(fell >= FALLS, `released asleep, the box fell ${n(fell)} m`)
})
