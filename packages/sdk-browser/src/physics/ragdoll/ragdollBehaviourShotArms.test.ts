// A shot's arms (`ragdollShot.cpp` armsWeight, blendArm, woundHand, armsOut): brought in and taken
// out over a moment, no hand to a wound on the back, both out toward the fall on 'brace', and a
// hand reaching for a grab, or held by a joint the page made, kept to it (`handFree`). Realism: a
// hand goes to a wound and leaves it with a hand's own motion, never a jerk; nobody presses a
// wound in the middle of the back; shot and thrown back, the arms go out behind; a hand catching
// a bar goes on catching it; a hand carrying a crate keeps carrying it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { angleOf, block, minus, pointOf, STEP, tipOf, tune } from './ragdollBehaviour.fixture.ts'
import { at, jointOf, n, rankOf, tuned } from './ragdollBehaviourBody.fixture.ts'
import { after, BULLET, fire, shotBody, type ShotBody } from './ragdollBehaviourShot.fixture.ts'
import { LANDS, sweepTime } from './ragdollGrip.fixture.ts'

const REACTION = tuned('body.reaction')
/** The chest's front, its right front and its back, in its bone's frame. */
const CHEST_FRONT = [0, 0.15, -0.13]
const CHEST_RIGHT = [0.08, 0.15, -0.1]
const CHEST_BACK = [0, 0.15, 0.12]
/** A bullet from in front, and from behind. */
const FROM_FRONT = [0, 0, BULLET]
const FROM_BEHIND = [0, 0, -BULLET]

/** `body`'s forearms' tips in its chest's frame now, left then right. */
function tipsInChest(body: ShotBody) {
  const { ragdoll } = body
  const chest = ragdoll.parts[rankOf(ragdoll, 'chest')]
  const turn = chest.quaternion.clone().invert()
  return ([-1, 1] as const).map((side) =>
    minus(tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', side)), chest.position).applyQuaternion(turn),
  )
}

/** The seconds the shot's arms come in over and go out over (`tuning.shot.holdWound`: "in over a
 *  fifth of a second, out over its last three tenths"), and how long they are held here. */
const ARMS_IN = 0.2
const ARMS_OUT = 0.3
const HOLD = 1
/** Seconds past its blend's end its tip is followed on its way in: its holds' settling there. */
const ARMS_SETTLE = 0.1

test("arms 'wound': the hand comes to the wound and leaves it smoothly — its forearm tip's speed never changes in a step by more than twice the blend's steepest", async () => {
  const body = await shotBody()
  tune(body.world, body.id, { shot: { holdWound: HOLD } })
  after(body, 1)
  const { ragdoll } = body
  const [chest, lower] = [rankOf(ragdoll, 'chest'), rankOf(ragdoll, 'lowerArm', 1)]
  const travel = tipOf(ragdoll, lower).distanceTo(pointOf(ragdoll, chest, CHEST_RIGHT))
  fire(body, chest, CHEST_RIGHT, FROM_FRONT, {}, 'wound')
  const tips: Vector3[] = []
  after(body, Math.round((REACTION + HOLD + ARMS_OUT) / STEP), () =>
    tips.push(tipOf(ragdoll, lower)),
  )
  // A smooth step 3s² − 2s³ over `ARMS_IN` changes its speed by at most 6·path/ARMS_IN² a second,
  // `path` the way its tip goes as the blend brings it in — an arc, the arm swinging round to the
  // chest, longer than the straight way —: twice that in one step is the bound.
  const [from, to] = [REACTION, REACTION + ARMS_IN + ARMS_SETTLE].map((s) => Math.round(s / STEP))
  let path = 0
  for (let f = from; f < to; f++) path += tips[f].distanceTo(tips[f - 1])
  const bound = (2 * 6 * path * STEP) / ARMS_IN ** 2
  const speed = (f: number) => minus(tips[f], tips[f - 1]).multiplyScalar(1 / STEP)
  let worst = 0,
    when = 0
  for (let f = Math.max(2, Math.round(REACTION / STEP)); f < tips.length; f++) {
    const jump = speed(f).distanceTo(speed(f - 1))
    if (jump > worst) [worst, when] = [jump, f + 1]
  }
  assert.ok(
    worst <= bound,
    `its tip's speed changed by ${n(worst, 2)} m/s in the step to ${at(when)}, ${n(bound, 2)} at most (its tip went ${n(path)} m, ${n(travel)} m straight to the wound)`,
  )
})

/** How far a forearm's tip may stand from the bare shot's before the arms react, metres. */
const SAME = 0.02

test("arms 'windmill': until body.reaction its arms are a bare shot's, within 2 cm", async () => {
  const [shot, bare] = [await shotBody(), await shotBody()]
  const chest = rankOf(shot.ragdoll, 'chest')
  fire(shot, chest, CHEST_FRONT, FROM_FRONT, {}, 'windmill')
  fire(bare, chest, CHEST_FRONT, FROM_FRONT, {})
  let most = 0
  for (let f = 0; f < Math.round(REACTION / STEP); f++) {
    after(shot, 1)
    after(bare, 1)
    for (const side of [-1, 1] as const) {
      const k = rankOf(shot.ragdoll, 'lowerArm', side)
      most = Math.max(most, tipOf(shot.ragdoll, k).distanceTo(tipOf(bare.ragdoll, k)))
    }
  }
  assert.ok(most <= SAME, `a forearm's tip ${n(most)} m from the bare shot's before body.reaction`)
})

/** How far a hand may leave its place by the chest, metres: the animation's, as a bare shot; and
 *  the seconds past body.reaction it is watched — a hand reaches a front wound by 0.6. */
const KEPT = 0.03
const BACK_WATCHED = 1

test("arms 'wound', shot in the back of the chest from behind: no hand goes to it, both within 3 cm of their place by the chest", async () => {
  const body = await shotBody()
  const rest = tipsInChest(body)
  fire(body, rankOf(body.ragdoll, 'chest'), CHEST_BACK, FROM_BEHIND, {}, 'wound')
  let most = 0
  after(body, Math.round((REACTION + BACK_WATCHED) / STEP), () => {
    for (const [s, tip] of tipsInChest(body).entries())
      most = Math.max(most, tip.distanceTo(rest[s]))
  })
  assert.ok(most <= KEPT, `a forearm's tip left its place by the chest by ${n(most)} m`)
})

/** Seconds after body.reaction the arms are read held out, and how far behind the shoulders along
 *  the bullet's way each tip then stands at least, metres: the arm's 0.53 m reach at 45° down. */
const OUT_READ = 0.4
const OUT_BEHIND = 0.3

test("arms 'brace', shot in the chest from in front: by body.reaction + 0.4 s both hands are out 0.3 m along the bullet's way, below the shoulders", async () => {
  const body = await shotBody()
  const { ragdoll } = body
  fire(body, rankOf(ragdoll, 'chest'), CHEST_FRONT, FROM_FRONT, {}, 'brace')
  after(body, Math.round((REACTION + OUT_READ) / STEP))
  const way = new Vector3(FROM_FRONT[0], FROM_FRONT[1], FROM_FRONT[2]).normalize()
  for (const side of [-1, 1] as const) {
    const shoulder = jointOf(ragdoll, rankOf(ragdoll, 'upperArm', side))
    const out = minus(tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', side)), shoulder)
    const told = `the ${side < 0 ? 'left' : 'right'} tip ${n(out.dot(way))} m along the bullet's way from its shoulder, ${n(out.y)} m up`
    assert.ok(out.dot(way) >= OUT_BEHIND && out.y < 0, told)
  }
})

/** The bar the right hand reaches for: 0.47 m from its shoulder, above and ahead, 3 cm thick. */
const BAR = new Vector3(0, 1.9, -0.25)
/** When after body.reaction the left hand is read on the wound, s, and how near it then, metres.
 *  The right hand grips the bar once its arm has swept there and landed (`sweepTime`, `LANDS`),
 *  `KNOCKED` s later at most: the bullet carries its shoulder 0.06 m back from the bar, out of its
 *  arm's reach until its balance has brought it back (0.37 s measured). */
const WOUND_READ = 0.6
const ON_WOUND = 0.08
const KNOCKED = 0.5

test("arms 'wound', the right hand reaching for a bar as the bullet lands: it grips on time, and the left hand takes the wound", async () => {
  const body = await shotBody()
  const { ragdoll } = body
  block(body.world, [0.4, 0.03, 0.03], BAR.toArray())
  const shoulder = jointOf(ragdoll, rankOf(ragdoll, 'upperArm', 1))
  const tip = tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', 1))
  const by = sweepTime(angleOf(minus(tip, shoulder), minus(BAR, shoulder))) + LANDS + KNOCKED
  ragdoll.grab(BAR, { hands: 1 })
  const grabbed = body.run.frame
  after(body, 1)
  const chest = rankOf(ragdoll, 'chest')
  fire(body, chest, CHEST_RIGHT, FROM_FRONT, {}, 'wound')
  after(body, Math.round((REACTION + WOUND_READ) / STEP))
  const left = tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', -1)).distanceTo(
    pointOf(ragdoll, chest, CHEST_RIGHT),
  )
  assert.ok(left <= ON_WOUND, `its left hand ${n(left)} m from the wound`)
  after(body, Math.max(0, Math.round(by / STEP) - (body.run.frame - grabbed)))
  const gripped = body.run.rose.get(S.gripping)
  assert.ok(
    gripped !== undefined && (gripped - grabbed) * STEP <= by,
    `gripping ${gripped === undefined ? 'never' : `${at(gripped - grabbed)} after the grab`}, ${n(by)} s at most`,
  )
})

/** A crate the right forearm carries, welded at its tip by a joint the page made: its sides, m,
 *  and its mass, kg. */
const CRATE = [0.1, 0.1, 0.1]
const CRATE_MASS = 1

/** Carrying `CRATE` welded to its right forearm's tip, shot in the chest's right front with `arms`
 *  and read body.reaction + `WOUND_READ` on: its left forearm's tip's distance to the wound, and
 *  its right one — the crate's place — in its chest's frame. */
async function carrying(arms: 'wound' | 'none') {
  const body = await shotBody()
  const { ragdoll, world } = body
  const forearm = ragdoll.part('lowerArm', 1)
  const centre = tipOf(ragdoll, forearm.index).add(new Vector3(CRATE[0] / 2, 0, 0))
  const crate = block(world, CRATE, centre.toArray(), CRATE_MASS)
  world.wanted.add(joint.fixed(forearm, crate, { collide: false }))
  world.touch()
  after(body, 1)
  const chest = rankOf(ragdoll, 'chest')
  fire(body, chest, CHEST_RIGHT, FROM_FRONT, {}, arms)
  after(body, Math.round((REACTION + WOUND_READ) / STEP))
  const left = tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', -1)).distanceTo(
    pointOf(ragdoll, chest, CHEST_RIGHT),
  )
  return { left, carried: tipsInChest(body)[1] }
}

test("arms 'wound', the right forearm welded to a crate it carries: that hand keeps to it, and the left hand takes the wound", async () => {
  const [shot, bare] = [await carrying('wound'), await carrying('none')]
  assert.ok(shot.left <= ON_WOUND, `its left hand ${n(shot.left)} m from the wound`)
  // Where a body shot with no reaction of its arms carries the crate, in the chest's frame.
  const off = shot.carried.distanceTo(bare.carried)
  assert.ok(off <= KEPT, `the crate ${n(off)} m from where a bare shot carries it, by the chest`)
})
